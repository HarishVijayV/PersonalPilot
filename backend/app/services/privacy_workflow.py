"""A reviewed model-masking result feeds one bounded, alias-only LLM/tool workflow."""

import json
import time

from fastapi import HTTPException
from pydantic import EmailStr, TypeAdapter, ValidationError

from app.services import llm
from app.services.privacy import AliasRegistry
from app.workspace_models import AgentTrace


def validate_contact(registry, arguments):
    """Resolve only approved aliases and check email syntax locally. Never send mail."""
    if not isinstance(arguments, dict) or set(arguments) - {
        "email_alias",
        "name_alias",
    }:
        raise ValueError("Unexpected contact validation arguments")
    email_alias = arguments.get("email_alias")
    email = registry.resolve(email_alias, "EMAIL")
    name_alias = arguments.get("name_alias")
    name = registry.resolve(name_alias, "PERSON_NAME") if name_alias else None
    try:
        TypeAdapter(EmailStr).validate_python(email)
        valid = True
    except ValidationError:
        valid = False
    resolved = {"email": email, **({"name": name} if name else {})}
    # This is the only tool result returned to the reasoning provider.
    masked = {
        "email": email_alias,
        "format_valid": valid,
        "check": "syntax_only_not_mailbox_verification",
        "action": "no_email_sent",
        **({"name": name_alias} if name_alias else {}),
    }
    return resolved, masked


async def run_reviewed_workflow(db, user_id, preview, model_id=None):
    model_id = llm.selected_config_id(db, user_id, model_id)
    began = time.monotonic()
    registry = AliasRegistry()
    registry.load_values(preview["mapping"])
    emails = [label for label in registry.values if label.startswith("[EMAIL_")]
    names = [label for label in registry.values if label.startswith("[PERSON_NAME_")]
    properties = {"email_alias": {"type": "string", "enum": emails}}
    if names:
        properties["name_alias"] = {"type": "string", "enum": names}
    tools = (
        [
            {
                "type": "function",
                "function": {
                    "name": "validate_contact",
                    "description": "Validate the syntax of a supplied contact email inside trusted Python; never sends email or checks mailbox ownership",
                    "parameters": {
                        "type": "object",
                        "properties": properties,
                        "required": ["email_alias"],
                        "additionalProperties": False,
                    },
                },
            }
        ]
        if emails
        else None
    )
    messages = [
        {
            "role": "system",
            "content": (
                "Help with the user's request using only the supplied masked text. "
                "Every bracketed alias must stay exactly unchanged. Never infer original values. "
                "When a contact email is present, use validate_contact before answering. "
                "Use only the approved function and its exact alias arguments. "
                "If the input is a contact record rather than a question, briefly summarize it. "
                "You may draft text but cannot send mail, save external records or take other actions. "
                "A syntax check does not verify that a mailbox exists."
            ),
        },
        {"role": "user", "content": preview["masked_text"]},
    ]
    message, selected = await llm.chat(db, messages, tools, model_id)
    calls = message.get("tool_calls") or []
    if tools and not calls:
        raise HTTPException(
            422,
            "The model skipped the required contact check. Try another tested model",
        )
    executed = []
    if calls:
        if len(calls) != 1 or not tools:
            raise HTTPException(422, "The model requested an unsupported tool sequence")
        try:
            call = calls[0]
            if call["function"]["name"] != "validate_contact":
                raise ValueError("Tool is not allowed")
            arguments = json.loads(call["function"]["arguments"])
            resolved, masked_result = validate_contact(registry, arguments)
            executed.append(
                {
                    "tool": "validate_contact",
                    "arguments": arguments,
                    "resolved_arguments": resolved,
                    "masked_result": masked_result,
                }
            )
            messages.extend(
                [
                    message,
                    {
                        "role": "tool",
                        "tool_call_id": call["id"],
                        "content": json.dumps(masked_result),
                    },
                ]
            )
        except (ValueError, KeyError, TypeError):
            raise HTTPException(
                422, "Tool request blocked: arguments must use approved aliases"
            ) from None
        message, selected = await llm.chat(db, messages, config_id=selected.id)
        if message.get("tool_calls"):
            raise HTTPException(
                422, "Only one validation call is allowed in this lab workflow"
            )
    masked_answer = message.get("content") or ""
    if not masked_answer.strip():
        raise HTTPException(422, "No usable masked answer was returned")
    try:
        answer = registry.restore(masked_answer)
    except ValueError as error:
        raise HTTPException(422, str(error)) from None
    trace = AgentTrace(
        user_id=user_id,
        agent="protected-lab",
        question=preview["masked_text"],
        answer=masked_answer,
        model=selected.model,
        sources=[],
        status="completed",
        tools=[
            {
                "tool": t["tool"],
                "arguments": t["arguments"],
                "result": t["masked_result"],
            }
            for t in executed
        ],
        elapsed_ms=int((time.monotonic() - began) * 1000),
    )
    db.add(trace)
    db.commit()
    # Originals are returned only to the authenticated owner of this preview, never to the LLM or trace log.
    return {
        "input": preview["input"],
        "candidate": preview["candidate"],
        "masked_input": preview["masked_text"],
        "mapping": registry.values,
        "masker_provider": preview["provider"],
        "tool_calls": executed,
        "masked_answer": masked_answer,
        "answer": answer,
        "model": selected.model,
        "trace_id": trace.id,
    }
