/** Browser-only Word rendering. The returned HTML is displayed in an opaque,
 * script-free iframe; document styles never enter the workspace DOM. */
export async function renderWordPreview(data: ArrayBuffer) {
  const { renderAsync } = await import("docx-preview");
  const preview = document.implementation.createHTMLDocument("Word resume");
  await renderAsync(data, preview.body, preview.head, {
    useBase64URL: true,
    renderAltChunks: false,
    renderComments: false,
    ignoreLastRenderedPageBreak: false,
    experimental: false,
  });

  preview.querySelectorAll("script,iframe,object,embed,link,base,meta,form,input,button,textarea,select,audio,video").forEach(el => el.remove());
  for (const element of preview.querySelectorAll("*")) {
    for (const attr of Array.from(element.attributes)) {
      if (/^on/i.test(attr.name) || ["srcdoc", "srcset", "action", "formaction"].includes(attr.name)) element.removeAttribute(attr.name);
    }
    if (element instanceof HTMLAnchorElement) {
      const href = safePreviewLink(element.getAttribute("href") || "");
      if (!href) element.removeAttribute("href");
      else if (href.startsWith("#")) element.setAttribute("href", href);
      else {
        element.setAttribute("href", href);
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noopener noreferrer");
      }
    }
    for (const attr of ["src", "href", "xlink:href"]) {
      if (element instanceof HTMLAnchorElement && attr === "href") continue;
      const value = element.getAttribute(attr);
      if (value && !value.startsWith("#") && !/^data:image\//i.test(value)) element.removeAttribute(attr);
    }
  }
  // A style name must not be able to close its HTML style element on serialization.
  preview.querySelectorAll("style").forEach(el => { el.textContent = (el.textContent || "").replace(/</g, "\\3c "); });
  const pages = Array.from(preview.querySelectorAll<HTMLElement>("section.docx"));
  if (!pages.length) throw new Error("This Word file has no displayable pages.");
  const width = Math.max(...pages.map(page => cssPixels(page.style.width)));
  const styles = Array.from(preview.head.querySelectorAll("style")).map(el => el.outerHTML).join("");
  const body = preview.body.innerHTML;
  if (styles.length + body.length > 15_000_000) throw new Error("This Word file is too complex for the browser preview.");
  return { styles, body, width, pages: pages.length };
}

export function safePreviewLink(value: string): string | null {
  if (/^#[\w.-]+$/.test(value)) return value;
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:", "tel:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function cssPixels(length: string) {
  const value = parseFloat(length);
  if (!Number.isFinite(value) || value <= 0) return 816;
  if (length.endsWith("pt")) return value * 96 / 72;
  if (length.endsWith("in")) return value * 96;
  if (length.endsWith("cm")) return value * 96 / 2.54;
  if (length.endsWith("mm")) return value * 96 / 25.4;
  return value;
}

export function wordPreviewDocument(styles: string, body: string, scale: number, spread = false, viewportWidth = 816) {
  const zoom = Number.isFinite(scale) ? Math.max(.1, Math.min(2, scale)) : 1;
  const width = Number.isFinite(viewportWidth) ? Math.max(1, Math.round(viewportWidth)) : 816;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'"><title>Word resume preview</title>${styles}<style>html{color-scheme:light;background:#e5e7eb}body{margin:0;width:${width}px;color:#111;display:flex;justify-content:safe center;align-items:flex-start}.docx-wrapper{background:transparent;padding:16px!important;width:max-content;box-sizing:content-box;flex-shrink:0;zoom:${zoom}}.docx-wrapper>section.docx{flex-shrink:0;box-shadow:0 1px 6px #0002;margin-bottom:16px}body.spread .docx-wrapper{display:grid;grid-template-columns:repeat(2,max-content);gap:16px;min-width:0;align-items:start}a{cursor:pointer}</style></head><body class="${spread ? "spread" : "single"}">${body}</body></html>`;
}
