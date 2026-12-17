import asyncio
import io
import json
import uuid
from types import SimpleNamespace

from pypdf import PdfReader
from app.services.resume_word import build_word, word_text
from app.core.crypto import decrypt
from app.db import SessionLocal
from app.models import ResumeVersion
from app.services import llm, chat_runs
from app.workspace_models import AssistantConversation, AppSetting


def call(name, arguments=None):
    return {"role": "assistant", "tool_calls": [{"id": "fixture", "type": "function", "function": {"name": name, "arguments": json.dumps(arguments or {})}}]}


def reply(text):
    return {"role": "assistant", "content": text}


def test_stop_cancels_provider_await_and_does_not_save_a_partial_reply(client, owner, monkeypatch):
    run_id = str(uuid.uuid4())
    cancelled = []
    async def chat(*args):
        chat_runs.set_state(owner["id"], run_id, "stop_requested")
        try:
            await asyncio.sleep(60)
        finally:
            cancelled.append(True)
    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "A harmless long request", "mask_pii": False, "request_id": run_id})
    assert response.status_code == 499 and cancelled
    with SessionLocal() as db:
        assert db.query(AssistantConversation).count() == 0
        assert db.get(AppSetting, chat_runs.key(owner["id"], run_id)).payload["state"] == "stopped"


def test_stop_is_owner_scoped_and_cannot_cancel_another_accounts_run(client, owner):
    run_id = str(uuid.uuid4())
    chat_runs.set_state(owner["id"], run_id, "running")
    client.cookies.clear()
    other = client.post("/api/auth/signup", json={"email": "stop-other@example.com", "password": "testing-password"}).json()
    assert client.post(f"/api/agents/runs/{run_id}/stop").status_code == 200
    assert not chat_runs.stopped(owner["id"], run_id)
    assert chat_runs.stopped(other["id"], run_id)


def test_editing_an_earlier_message_creates_a_branch_and_preserves_saved_original(client, owner, monkeypatch):
    async def chat(db, messages, *args):
        return reply("Original reply."), SimpleNamespace(model="fixture")
    monkeypatch.setattr(llm, "chat", chat)
    first = client.post("/api/agents/ask", json={"message": "First question", "mask_pii": False}).json()
    second = client.post("/api/agents/ask", json={"message": "Second question", "mask_pii": False, "conversation_id": first["conversation_id"]}).json()
    saved = client.post("/api/demos", json={"workspace": "assistant", "source_id": first["conversation_id"]}).json()
    branch = client.post("/api/agents/branch", json={"workspace": "assistant", "saved_chat_id": saved["id"], "before_trace_id": second["trace_id"]})
    assert branch.status_code == 200, branch.text
    assert branch.json()["conversation_id"] != first["conversation_id"]
    assert len(branch.json()["exchanges"]) == 1
    with SessionLocal() as db:
        context = json.loads(decrypt(db.get(AssistantConversation, branch.json()["conversation_id"]).encrypted_payload))
        assert "Second question" not in json.dumps(context)
    assert len(client.get(f"/api/demos/{saved['id']}").json()["content"]["exchanges"]) == 2


def test_resume_small_edit_uses_selected_inactive_word_and_preserves_original(client, owner, monkeypatch):
    source=build_word('Jack Smith\n\nCGPA: 8.96. Python and SQL.')
    with SessionLocal() as db:
        active=ResumeVersion(user_id=owner['id'],label='Active',content_text='CGPA: 9.0',is_active=True,source_format='txt')
        selected=ResumeVersion(user_id=owner['id'],label='Selected Word',content_text=word_text(source),original_file=source,source_format='docx',is_active=False)
        db.add_all([active,selected]);db.commit();active_id,selected_id=active.id,selected.id
    calls=[]
    async def chat(db,messages,*args):
        calls.append(1)
        if len(calls)==1:return call('get_resume'),SimpleNamespace(model='fixture')
        if len(calls)==2:
            assert '8.96' in messages[-1]['content']
            return call('edit_resume',{'replacements':[{'old':'8.96','new':'8.95'}]}),SimpleNamespace(model='fixture')
        return reply('The Word correction is ready to review.'),SimpleNamespace(model='fixture')
    monkeypatch.setattr(llm,'chat',chat)
    response=client.post('/api/agents/ask',json={'message':'Correct my CGPA to 8.95','agent':'resume_tailor','mask_pii':False,'resume_version_id':selected_id})
    assert response.status_code==200,response.text
    with SessionLocal() as db:
        draft=db.get(ResumeVersion,response.json()['resume_draft_id'])
        assert draft.source_format=='docx' and not draft.is_active and '8.95' in word_text(draft.original_file)
        assert db.get(ResumeVersion,active_id).is_active and db.get(ResumeVersion,selected_id).original_file==source


def test_ambiguous_resume_edit_asks_one_clarification_without_guessing_or_saving(client, owner, monkeypatch):
    with SessionLocal() as db:
        db.add(ResumeVersion(user_id=owner["id"], label="Active", content_text="Python in Projects. Python in Skills.", source_format="txt", is_active=True)); db.commit()
    calls = []
    async def chat(db, messages, schemas, *args):
        calls.append(1)
        if len(calls) == 1:
            return call("edit_resume", {"replacements": [{"old": "Python", "new": "SQL"}]}), SimpleNamespace(model="fixture")
        assert schemas == [] and "needs_clarification" in json.dumps(messages)
        return reply("Should I change Python in Projects or in Skills?"), SimpleNamespace(model="fixture")
    monkeypatch.setattr(llm, "chat", chat)
    result = client.post("/api/agents/ask", json={"message": "Change Python to SQL", "agent": "resume_tailor", "mask_pii": False})
    assert result.status_code == 200 and "Projects or in Skills" in result.json()["answer"]
    with SessionLocal() as db:
        assert db.query(ResumeVersion).count() == 1


def test_word_export_keeps_readable_unicode(client, owner):
    row=client.post('/api/resume/save',json={'content_text':'Jack Smith\n\nEducation\n\nCGPA: 8.95\n\nPython — SQL — FastAPI'}).json()
    response=client.get(f"/api/resume/download?fmt=docx&version_id={row['id']}")
    assert response.status_code==200
    text=word_text(response.content)
    assert '8.95' in text and 'Jack Smith' in text and 'Python — SQL' in text


def test_legacy_source_can_export_word_without_any_compiler(client, owner):
    source=r'\documentclass{article}\titleformat{\section}{\large}{}{0em}{}[\rule{\textwidth}{0.6pt}]\begin{document}Jack Smith\\[4pt]Python\; SQL\section*{Education}CGPA 8.95\end{document}'
    with SessionLocal() as db:
        row=ResumeVersion(user_id=owner['id'],label='Older draft',source_format='tex',content_latex=source,content_text='old stale parse 0em[0.6pt]',is_active=False)
        db.add(row);db.commit();identifier=row.id
    response=client.get(f'/api/resume/download?fmt=docx&version_id={identifier}')
    assert response.status_code==200
    text=word_text(response.content)
    assert 'Jack Smith' in text and '8.95' in text and '0em' not in text and '[4pt]' not in text
    assert client.get('/api/resume/renderers').status_code==404


def test_resume_upload_accepts_only_pdf_and_word(client, owner):
    for extension in ('tex','txt','md','doc'):
        response=client.post('/api/resume/upload',files={'file':('resume.'+extension,b'Not a supported resume','text/plain')})
        assert response.status_code==400
    assert client.get('/api/resume/download?fmt=tex').status_code==422


def test_ambiguous_followup_stops_after_one_clarification_without_guessing(client, owner, monkeypatch):
    with SessionLocal() as db:
        db.add(ResumeVersion(user_id=owner['id'], label='Active', content_text='Python in Projects. Python in Skills.', source_format='txt', is_active=True)); db.commit()
    calls=[]
    async def chat(db, messages, schemas, *args):
        calls.append(1)
        if len(calls) in {1,3}:
            return call('edit_resume', {'replacements':[{'old':'Python','new':'SQL'}]}), SimpleNamespace(model='fixture')
        return reply('Should I change Projects or Skills?'), SimpleNamespace(model='fixture')
    monkeypatch.setattr(llm,'chat',chat)
    first=client.post('/api/agents/ask',json={'message':'Change Python to SQL','agent':'resume_tailor','mask_pii':False}).json()
    second=client.post('/api/agents/ask',json={'message':'Whatever is best','agent':'resume_tailor','mask_pii':False,'conversation_id':first['conversation_id']})
    assert second.status_code==200 and '?' not in second.json()['answer']
    assert 'No external change' in second.json()['answer'] and len(calls)==4
    with SessionLocal() as db:
        assert db.query(ResumeVersion).count()==1


def test_masking_structured_latex_never_breaks_json_escaping():
    from app.services.privacy import AliasRegistry, mask_structure
    raw = {"source": r"\newcommand{\contact}{Maya Patel: maya@example.com}", "nested": [{"phone": "+1 202-555-0123"}], "count": 3, "enabled": True}
    registry = AliasRegistry()
    masked = mask_structure(raw, registry, ["Maya Patel"])
    roundtrip = json.loads(json.dumps(masked))
    assert roundtrip["source"].startswith(r"\newcommand")
    assert "maya@example.com" not in json.dumps(roundtrip)
    assert registry.restore(roundtrip["source"]) == raw["source"]
    assert roundtrip["count"] == 3 and roundtrip["enabled"] is True


def test_repeated_tool_request_reuses_real_evidence_instead_of_an_empty_notice(client, owner, monkeypatch):
    from app.routers import assistant
    from app.core.crypto import encrypt
    from app.workspace_models import ServiceCredential
    with SessionLocal() as db:
        db.add(ServiceCredential(user_id=owner["id"], service="github", encrypted_access_token=encrypt("fixture"), encrypted_settings=encrypt(json.dumps({"repositories": ["demo/portfolio"]}))))
        db.commit()
    original, executed, calls = assistant.run_connector, [], []
    async def tool(*args):
        executed.append(1)
        return await original(*args)
    async def chat(db, messages, *args):
        calls.append(1)
        if len(calls) < 3:
            return call("github_repositories"), SimpleNamespace(model="fixture")
        result = json.loads(messages[-1]["content"])
        assert result["repositories"] == ["demo/portfolio"] and "notice" not in result
        return reply("The enabled repository is demo/portfolio."), SimpleNamespace(model="fixture")
    monkeypatch.setattr(assistant, "run_connector", tool)
    monkeypatch.setattr(llm, "chat", chat)
    response = client.post("/api/agents/ask", json={"message": "Which repository is enabled?", "mask_pii": False})
    assert response.status_code == 200 and len(executed) == 1
