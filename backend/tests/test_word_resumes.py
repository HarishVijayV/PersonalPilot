import io
import zipfile

from docx import Document
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.opc.constants import RELATIONSHIP_TYPE

from app.services.resume_word import build_word, word_text, paragraphs


def template():
    doc = Document()
    name = doc.add_paragraph()
    name.add_run("Jack Smith").bold = True
    doc.add_paragraph("Education", style="Heading 1")
    grade = doc.add_paragraph()
    grade.add_run("CGPA: ").bold = True
    grade.add_run("8.96").italic = True
    doc.add_paragraph("Before the table")
    table = doc.add_table(rows=1, cols=2)
    table.cell(0, 0).text = "Python"
    table.cell(0, 1).text = "SQL"
    doc.add_paragraph("After the table")
    link = doc.add_paragraph()
    hyperlink = OxmlElement("w:hyperlink")
    hyperlink.set(
        qn("r:id"),
        doc.part.relate_to(
            "https://example.com/portfolio",
            RELATIONSHIP_TYPE.HYPERLINK,
            is_external=True,
        ),
    )
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.text = "Portfolio"
    run.append(text)
    hyperlink.append(run)
    link._p.append(hyperlink)
    output = io.BytesIO()
    doc.save(output)
    return output.getvalue()


def test_small_word_edit_preserves_runs_styles_tables_and_link_relationships(
    client, owner
):
    original = template()
    upload = client.post(
        "/api/resume/upload",
        files={
            "file": (
                "resume.docx",
                original,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert upload.status_code == 201
    before = word_text(original)
    result = client.post(
        "/api/resume/save",
        json={
            "base_version_id": upload.json()["id"],
            "content_text": before.replace("8.96", "8.95"),
        },
    )
    assert result.status_code == 201, result.text
    download = client.get(
        "/api/resume/download",
        params={"fmt": "docx", "version_id": result.json()["id"]},
    )
    changed = Document(io.BytesIO(download.content))
    assert changed.paragraphs[0].runs[0].bold
    assert changed.paragraphs[1].style.name == "Heading 1"
    assert changed.paragraphs[2].runs[0].bold and changed.paragraphs[2].runs[1].italic
    assert changed.paragraphs[2].text == "CGPA: 8.95"
    assert changed.tables[0].cell(0, 1).text == "SQL"
    assert any(
        r.target_ref == "https://example.com/portfolio"
        for r in changed.part.rels.values()
    )
    with (
        zipfile.ZipFile(io.BytesIO(original)) as old,
        zipfile.ZipFile(io.BytesIO(download.content)) as new,
    ):
        assert old.read("word/styles.xml") == new.read("word/styles.xml")
        assert old.read("word/_rels/document.xml.rels") == new.read(
            "word/_rels/document.xml.rels"
        )
    assert (
        client.get(
            "/api/resume/download",
            params={"fmt": "docx", "version_id": upload.json()["id"]},
        ).content
        == original
    )


def test_word_body_order_includes_tables_in_place_and_unchanged_download_is_exact():
    original = template()
    text = word_text(original)
    assert (
        text.index("Before the table")
        < text.index("Python")
        < text.index("After the table")
    )
    assert build_word(text, original) == original


def test_word_paragraph_insertion_and_deletion_keep_unrelated_table():
    original = template()
    before = word_text(original)
    after = before.replace(
        "Before the table", "First new paragraph\n\nSecond new paragraph"
    ).replace("After the table\n\n", "")
    updated = build_word(after, original)
    assert word_text(updated) == after
    assert Document(io.BytesIO(updated)).tables[0].cell(0, 0).text == "Python"


def test_replacement_across_word_runs_keeps_unaffected_formatting():
    original = template()
    text = word_text(original).replace("CGPA: 8.96", "Grade: 8.95")
    updated = Document(io.BytesIO(build_word(text, original)))
    assert updated.paragraphs[2].text == "Grade: 8.95"
    assert updated.paragraphs[0].runs[0].bold


def test_pdf_is_read_only_even_when_save_endpoint_is_called_directly(client, owner):
    from reportlab.pdfgen import canvas

    output = io.BytesIO()
    pdf = canvas.Canvas(output)
    pdf.drawString(72, 700, "Jack Smith, Python developer")
    pdf.save()
    upload = client.post(
        "/api/resume/upload",
        files={"file": ("resume.pdf", output.getvalue(), "application/pdf")},
    ).json()
    result = client.post(
        "/api/resume/save",
        json={"base_version_id": upload["id"], "content_text": "Different details"},
    )
    assert result.status_code == 409
    assert client.get("/api/resume/active").json()["id"] == upload["id"]


def test_word_base_version_cannot_be_taken_from_another_account(client, owner):
    first = client.post(
        "/api/resume/upload",
        files={
            "file": (
                "resume.docx",
                template(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    ).json()
    client.post(
        "/api/auth/signup",
        json={"email": "other-word@example.com", "password": "testing-password"},
    )
    result = client.post(
        "/api/resume/save",
        json={"base_version_id": first["id"], "content_text": "Stolen template"},
    )
    assert result.status_code == 404
