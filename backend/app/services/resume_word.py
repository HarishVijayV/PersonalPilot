"""Word resume text edits without a local office service or TeX compiler."""

import io
import zipfile
from copy import deepcopy
from difflib import SequenceMatcher

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph
from docx.table import Table
from docx.shared import Inches, Pt
from fastapi import HTTPException


def open_word(data):
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if (
                len(entries) > 2000
                or sum(item.file_size for item in entries) > 30_000_000
            ):
                raise HTTPException(
                    413, "This Word document expands beyond the supported size"
                )
            if any("vbaproject" in item.filename.lower() for item in entries):
                raise HTTPException(400, "Upload a standard .docx file without macros")
        return Document(io.BytesIO(data))
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            400, "This Word file could not be read. Save it as .docx and upload again."
        ) from None


def paragraphs(parent):
    container = parent.element.body if hasattr(parent, "element") else parent._tc
    seen = set()
    for element in container:
        if element.tag == qn("w:p"):
            yield Paragraph(element, parent)
        elif element.tag == qn("w:tbl"):
            for row in Table(element, parent).rows:
                for cell in row.cells:
                    if cell._tc not in seen:
                        seen.add(cell._tc)
                        yield from paragraphs(cell)


def word_text(data):
    return "\n\n".join(p.text for p in paragraphs(open_word(data)))


def replace_paragraph(paragraph, value):
    if paragraph.text == value:
        return
    nodes = paragraph._p.xpath(".//w:t")
    old = "".join(node.text or "" for node in nodes)
    if not nodes or old != paragraph.text or "\n" in value or "\t" in value:
        # Preserve paragraph styling for line-break edits; ordinary wording
        # changes use the run-preserving path below, including hyperlinks.
        first = paragraph.runs[0] if paragraph.runs else None
        properties = (
            deepcopy(first._r.rPr)
            if first is not None and first._r.rPr is not None
            else None
        )
        paragraph.clear()
        run = paragraph.add_run(value)
        if properties is not None:
            run._r.insert(0, properties)
        return
    bounds, offset = [], 0
    for node in nodes:
        bounds.append((offset, offset + len(node.text or ""), node))
        offset = bounds[-1][1]
    for op, start, end, new_start, new_end in reversed(
        SequenceMatcher(None, old, value, autojunk=False).get_opcodes()
    ):
        if op == "equal":
            continue
        first_index = next(
            (i for i, (a, b, _) in enumerate(bounds) if a <= start < b), len(bounds) - 1
        )
        last_index = (
            first_index
            if start == end
            else next(
                (i for i, (a, b, _) in enumerate(bounds) if a < end <= b),
                len(bounds) - 1,
            )
        )
        a, _, first = bounds[first_index]
        b, _, last = bounds[last_index]
        prefix = (first.text or "")[: start - a]
        suffix = (last.text or "")[end - b :]
        first.text = (
            prefix
            + value[new_start:new_end]
            + (suffix if first_index == last_index else "")
        )
        for _, _, node in bounds[first_index + 1 : last_index]:
            node.text = ""
        if first_index != last_index:
            last.text = suffix
        first.set(qn("xml:space"), "preserve")


def insert_after(anchor, text):
    element = OxmlElement("w:p")
    if anchor._p.pPr is not None:
        element.append(deepcopy(anchor._p.pPr))
    anchor._p.addnext(element)
    paragraph = Paragraph(element, anchor._parent)
    paragraph.add_run(text)
    return paragraph


def remove_paragraph(paragraph):
    parent = paragraph._p.getparent()
    if parent.tag == qn("w:tc") and len(parent.findall(qn("w:p"))) <= 1:
        paragraph.clear()
    else:
        parent.remove(paragraph._p)


def build_word(text, original=None):
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if not text.strip() or len(text) > 50_000:
        raise HTTPException(422, "Add resume text, up to 50,000 characters")
    if original:
        doc = open_word(original)
        old = list(paragraphs(doc))
        previous = "\n\n".join(p.text for p in old)
        if previous == text:
            return original
        parts = text.split("\n\n")
        if len(parts) > 2000:
            raise HTTPException(413, "Too many resume paragraphs")
        if not old:
            doc.add_paragraph(text)
        else:
            for op, a, b, c, d in reversed(
                SequenceMatcher(
                    None, [p.text for p in old], parts, autojunk=False
                ).get_opcodes()
            ):
                if op == "equal":
                    continue
                shared = min(b - a, d - c)
                for index in range(shared):
                    replace_paragraph(old[a + index], parts[c + index])
                for paragraph in reversed(old[a + shared : b]):
                    remove_paragraph(paragraph)
                if d - c > shared:
                    if a + shared:
                        anchor = old[a + shared - 1]
                        for value in parts[c + shared : d]:
                            anchor = insert_after(anchor, value)
                    else:
                        anchor = old[0]
                        for value in parts[c + shared : d]:
                            anchor.insert_paragraph_before(value, style=anchor.style)
    else:
        doc = Document()
        for section in doc.sections:
            section.top_margin = section.bottom_margin = Inches(0.75)
            section.left_margin = section.right_margin = Inches(0.75)
        style = doc.styles["Normal"]
        style.font.name = "Times New Roman"
        style.font.size = Pt(12)
        style.paragraph_format.space_after = Pt(6)
        style.paragraph_format.line_spacing = 1.1
        for index, value in enumerate(text.split("\n\n")):
            paragraph = doc.add_paragraph(value)
            if index == 0:
                for run in paragraph.runs:
                    run.bold = True
                    run.font.size = Pt(18)
    output = io.BytesIO()
    doc.save(output)
    if len(output.getvalue()) > 3 * 1024 * 1024:
        raise HTTPException(413, "Updated Word resume exceeds 3 MB")
    return output.getvalue()


def version_text(row):
    if row.source_format == "docx" and row.original_file:
        return word_text(row.original_file)
    if row.content_latex:
        from app.core.resume_parser import latex_to_text

        return latex_to_text(row.content_latex)
    return row.content_text or ""
