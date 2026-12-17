import test from "node:test";
import assert from "node:assert/strict";
import { presentAnswer, numberedSources, sourceKind } from "../src/lib/chatPresentation.ts";

test("citations are numbered per document with working references, including repeated chunks", () => {
  const sources = [{ document_id: "doc-a", citation: "D:doc-a:0", title: "Policy.pdf", excerpt: "45 days", score: 1 },
    { document_id: "doc-a", citation: "D:doc-a:1", title: "Policy.pdf", excerpt: "Contact", score: 1 },
    { document_id: "doc-b", citation: "D:doc-b:0", title: "Notes.txt", excerpt: "Other", score: 1 }];
  assert.equal(numberedSources(sources).length, 2);
  const text = presentAnswer("45 days [D:doc-a:0]. Contact [D:doc-a:1]. Other [D:doc-b:0].", sources);
  assert.equal(text, "45 days [[1]](/documents?document=doc-a). Contact [[1]](/documents?document=doc-a). Other [[2]](/documents?document=doc-b).");
  assert.equal(sourceKind(sources[0]), "PDF");
});
test("legacy proposal bookkeeping is hidden without breaking resource URLs", () => {
  const id = "85fed859-4df0-4bdd-95d5-0a44362ecb40";
  const answer = `Ready for review.\n- **Proposal ID:** \`${id}\`\nOpen [document](https://example.com/${id}).`;
  const rendered = presentAnswer(answer);
  assert.ok(!rendered.includes("Proposal ID"));
  assert.ok(rendered.includes(`https://example.com/${id}`));
  assert.ok(rendered.includes("Ready for review"));
});
test("an unknown source never gets a fabricated numbered citation", () => {
  assert.equal(presentAnswer("Claim [D:missing:0]"), "Claim [Source]");
});
test("human labels replace function names while tool traces stay untouched", () => {
  const raw = "Checked using `search_jobs` and `get_job`.";
  assert.equal(presentAnswer(raw), "Checked using find jobs and read job details.");
  assert.equal(raw, "Checked using `search_jobs` and `get_job`.");
});
test("resume source and other fenced code remain byte-for-byte intact", () => {
  const code = "```latex\n\\newcommand{\\get_resume}{85fed859-4df0-4bdd-95d5-0a44362ecb40}\n```";
  assert.equal(presentAnswer(`Source:\n${code}\n\n\nDone.`), `Source:\n${code}\n\nDone.`);
});
