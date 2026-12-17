"""Unicode text preview and optional authenticated local, isolated LaTeX rendering."""
import io
import re
from html import escape
from pathlib import Path
import httpx
from app.services.masking import laptop_connection


async def local_latex(db, source):
    url, token, enabled = laptop_connection(db)
    if not enabled:
        return None, "Local renderer offline; showing formatted text."
    if hasattr(token, "get_secret_value"):
        token = token.get_secret_value()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=5), follow_redirects=False) as client:
            response = await client.post(url.rstrip("/") + "/latex/render", headers={"Authorization": "Bearer " + token, "ngrok-skip-browser-warning": "true"}, json={"source": source})
        if response.status_code == 200 and response.content.startswith(b"%PDF-") and len(response.content) <= 3_000_000:
            return response.content, None
        if response.status_code == 422:
            return None, "LaTeX source needs correction; showing formatted text."
    except httpx.HTTPError:
        pass
    return None, "Local renderer unavailable; showing formatted text."


def formatted_pdf(text):
    import reportlab
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, HRFlowable
    fonts = Path(reportlab.__file__).parent / "fonts"
    for name, file in (("ResumeSans", "Vera.ttf"), ("ResumeSansBold", "VeraBd.ttf")):
        if name not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(name, str(fonts / file)))
    body = ParagraphStyle("ResumeBody", fontName="ResumeSans", fontSize=8.7, leading=12, spaceAfter=3)
    heading = ParagraphStyle("ResumeHeading", fontName="ResumeSansBold", fontSize=10, leading=14, spaceBefore=9, spaceAfter=4)
    title = ParagraphStyle("ResumeName", fontName="ResumeSansBold", fontSize=17, leading=21, spaceAfter=7)
    sections = {"education", "experience", "work experience", "professional experience", "projects", "technical skills", "skills", "certifications", "publications", "research", "research & publications", "achievements", "awards", "summary", "professional summary", "book chapters"}
    lines = [re.sub(r"[\x00-\x08\x0b-\x1f\ue000-\uf8ff]", "", line).strip() for line in text.splitlines()]
    flow, first = [], True
    for line in lines:
        if not line:
            if flow:
                flow.append(Spacer(1, 3))
            continue
        if first:
            flow.append(Paragraph(escape(line), title)); first = False
        elif line.rstrip(":").casefold() in sections:
            flow.extend([Paragraph(escape(line.rstrip(":")), heading), HRFlowable(width="100%", thickness=0.4, color=colors.HexColor("#647b78")), Spacer(1, 4)])
        else:
            flow.append(Paragraph(escape(line), body))
    buffer = io.BytesIO()
    SimpleDocTemplate(buffer, rightMargin=36, leftMargin=36, topMargin=30, bottomMargin=30).build(flow)
    return buffer.getvalue()
