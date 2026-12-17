import test from "node:test";
import assert from "node:assert/strict";
import { safePreviewLink } from "../src/lib/wordPreview.ts";

test("Word hyperlinks cannot execute code, load local files or reuse authenticated app routes", () => {
  for (const href of ["javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,<script>alert(1)</script>", "file:///C:/private.txt", "vbscript:msgbox(1)", "/api/auth/logout", "//example.com", "about:blank"]) {
    assert.equal(safePreviewLink(href), null, href);
  }
});

test("Word preview keeps ordinary web, mail, telephone and document-anchor links", () => {
  for (const href of ["https://example.com/portfolio", "mailto:jack@example.com", "tel:+15555550100", "#education"]) assert.equal(safePreviewLink(href), href);
  assert.equal(safePreviewLink("https://example.com/a b"), "https://example.com/a%20b");
});
