"""Exact alias reconstruction for reviewed text and known contact fields.

The generative model proposes spans. Alignment proves which source values those
labels refer to; it does not prove that the model found every sensitive entity.
"""

import json
import re

import regex
from fastapi import HTTPException

TAG = re.compile(r"\[([A-Z][A-Z_]*?)_(\d+)\]")
EMAIL = re.compile(
    r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+"
)
PHONE = re.compile(r"(?<!\w)\+?\d[\d ()-]{7,22}\d(?!\w)")


def mask_structure(value, registry, names=()):
    """Mask string leaves before JSON encoding, preserving escapes and data types."""
    if isinstance(value, str):
        return registry.mask_known(value, names)
    if isinstance(value, list):
        return [mask_structure(item, registry, names) for item in value]
    if isinstance(value, dict):
        return {key: mask_structure(item, registry, names) for key, item in value.items()}
    return value


class AliasRegistry:
    def __init__(self):
        self.values = {}
        self.reverse = {}
        self.counts = {}

    def load_values(self, values):
        for label, value in values.items():
            match = TAG.fullmatch(label)
            if not match or not isinstance(value, str):
                raise ValueError("Invalid saved alias map")
            kind, number = match.groups()
            self.values[label] = value
            self.reverse[(kind, value)] = label
            self.counts[kind] = max(self.counts.get(kind, 0), int(number))

    def alias(self, kind, value):
        key = (kind, value)
        if key not in self.reverse:
            self.counts[kind] = self.counts.get(kind, 0) + 1
            label = f"[{kind}_{self.counts[kind]}]"
            self.reverse[key] = label
            self.values[label] = value
        return self.reverse[key]

    def mask_known(self, text, names=()):
        spans = contact_spans(text, names)
        # Include values already approved elsewhere in this request.
        for label, value in self.values.copy().items():
            kind = TAG.fullmatch(label).group(1)
            for match in re.finditer(re.escape(value), text):
                spans.append((match.start(), match.end(), kind))
        return render(text, merge_spans(spans), self)[0]

    def restore(self, text):
        unknown = {match.group(0) for match in TAG.finditer(text)} - self.values.keys()
        if unknown:
            raise ValueError(
                "The model referenced an unapproved alias; the answer was not restored"
            )
        return TAG.sub(lambda match: self.values[match.group(0)], text)

    def resolve(self, alias, kind=None):
        if alias not in self.values or (kind and not alias.startswith(f"[{kind}_")):
            raise ValueError(
                "Tool argument is not an approved alias of the required type"
            )
        return self.values[alias]


def contact_spans(text, names=()):
    spans = [(m.start(), m.end(), "EMAIL") for m in EMAIL.finditer(text)]
    spans += [
        (m.start(), m.end(), "PHONE")
        for m in PHONE.finditer(text)
        if 9 <= len(re.sub(r"\D", "", m.group())) <= 15
    ]
    for name in names:
        if name and len(name.strip()) >= 2:
            spans += [
                (m.start(), m.end(), "PERSON_NAME")
                for m in re.finditer(re.escape(name.strip()), text, re.I)
            ]
    return spans


def merge_spans(spans):
    result = []
    for start, end, kind in sorted(set(spans), key=lambda s: (s[0], -s[1])):
        if result and start < result[-1][1]:
            previous = result[-1]
            if end <= previous[1]:
                continue
            result[-1] = (previous[0], end, "SENSITIVE")
        else:
            result.append((start, end, kind))
    return result


def render(text, spans, registry):
    parts, metadata, cursor = [], [], 0
    for start, end, kind in spans:
        label = registry.alias(kind, text[start:end])
        parts.extend([text[cursor:start], label])
        metadata.append({"start": start, "end": end, "alias": label})
        cursor = end
    parts.append(text[cursor:])
    return "".join(parts), metadata


def validate_masked_source(original, masked, names=()):
    if len(original) > 200000 or len(masked) > 220000:
        raise ValueError("Review a smaller document")
    parts = TAG.split(masked)
    matches = list(TAG.finditer(masked))
    if len(matches) > 200:
        raise ValueError("Too many aliases in one review; split the document")
    pieces, cursor = [], 0
    for index, match in enumerate(matches):
        pieces.append(regex.escape(masked[cursor : match.start()]))
        pieces.append(f"(?P<value{index}>.+?)")
        cursor = match.end()
    pieces.append(regex.escape(masked[cursor:]))
    try:
        aligned = regex.fullmatch(
            "".join(pieces), original, flags=regex.DOTALL, timeout=0.15
        )
    except TimeoutError:
        raise ValueError(
            "Alias alignment is ambiguous; review a smaller passage"
        ) from None
    if aligned is None:
        raise ValueError(
            "Masked text changed ordinary source text; use labels without rewriting the source"
        )
    spans, proposed_values = [], {}
    for index, match in enumerate(matches):
        value = aligned.group(f"value{index}")
        label = match.group(0)
        if label in proposed_values and proposed_values[label] != value:
            raise ValueError(
                "One proposed alias refers to different values; use separate labels"
            )
        proposed_values[label] = value
        spans.append((*aligned.span(f"value{index}"), match.group(1)))
    spans += contact_spans(original, names)
    registry = AliasRegistry()
    final_text, metadata = render(original, merge_spans(spans), registry)
    return final_text, {"values": registry.values, "spans": metadata}


def contact_preview(original, names=()):
    registry = AliasRegistry()
    text, metadata = render(
        original, merge_spans(contact_spans(original, names)), registry
    )
    return text, {"values": registry.values, "spans": metadata}


def check_introduced_name(original, masked):
    """A narrow review guard, not a general person detector or model accuracy claim."""
    ordinary = {
        "a",
        "an",
        "the",
        "from",
        "at",
        "in",
        "on",
        "not",
        "working",
        "looking",
        "trying",
        "using",
        "here",
        "ready",
        "sorry",
        "happy",
        "done",
        "interested",
        "available",
        "applying",
        "going",
        "doing",
        "waiting",
        "new",
        "back",
        "currently",
        "sure",
        "unable",
        "seeking",
        "writing",
        "asking",
        "learning",
        "glad",
    }
    for match in re.finditer(
        r"\b(?:i['’]m|i am|im|my name is|call me)\s+([^\W\d_][\w'-]{1,39})",
        original,
        re.I,
    ):
        name = match.group(1)
        if name.lower() not in ordinary and re.search(
            r"(?<!\w)" + re.escape(name) + r"(?!\w)", masked, re.I
        ):
            raise ValueError(
                "A possible self-introduced name is still visible. Replace that private span with a typed label and validate the correction"
            )


def render_private_excerpt(original, mapping, start, end, registry):
    parts, cursor = [], start
    for span in mapping["spans"]:
        if span["end"] <= start or span["start"] >= end:
            continue
        left, right = max(start, span["start"]), min(end, span["end"])
        parts.append(original[cursor:left])
        old = span["alias"]
        kind = TAG.fullmatch(old).group(1)
        parts.append(registry.alias(kind, mapping["values"][old]))
        cursor = right
    parts.append(original[cursor:end])
    return "".join(parts)
