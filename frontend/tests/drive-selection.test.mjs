import test from "node:test";
import assert from "node:assert/strict";
import { selectedDriveIds, importDriveSelection } from "../src/lib/driveSelection.ts";

test("every selected file is retained in order and duplicate IDs are removed", () => {
  assert.deepEqual(selectedDriveIds([{ id: "file00001" }, { id: "file00002" }, { id: "file00001" }]), ["file00001", "file00002"]);
});

test("invalid IDs and oversized selections fail before making requests", async () => {
  assert.throws(() => selectedDriveIds([{ id: "../private" }]), /invalid/);
  const ids = Array.from({ length: 31 }, (_, i) => `file${String(i).padStart(5, '0')}`);
  let calls = 0;
  await assert.rejects(importDriveSelection(ids, async () => { calls++; }, async () => {}), /30/);
  assert.equal(calls, 0);
});

test("all files are imported and indexed once in a bounded sequential batch", async () => {
  const operations = [];
  const result = await importDriveSelection(["file00001", "file00002", "file00001"], async (id) => {
    operations.push(`import:${id}`);
    return { id: `doc-${id}`, title: id };
  }, async (document) => { operations.push(`index:${document.id}`); });
  assert.deepEqual(operations, ['import:file00001', 'index:doc-file00001', 'import:file00002', 'index:doc-file00002']);
  assert.equal(result.imported.length, 2);
  assert.equal(result.indexed.length, 2);
  assert.deepEqual(result.failures, []);
});

test("one rejected import does not discard or silently skip another selected file", async () => {
  const result = await importDriveSelection(["file00001", "file00002"], async (id) => {
    if (id === 'file00001') throw new Error('No permission');
    return { id: 'doc-2', title: 'Second file' };
  }, async () => {});
  assert.equal(result.imported.length, 1);
  assert.equal(result.indexed.length, 1);
  assert.deepEqual(result.failures, [{ fileId: 'file00001', message: 'No permission' }]);
});

test("index failure preserves the imported document and never repeats the upload", async () => {
  let imports = 0;
  const result = await importDriveSelection(["file00001"], async () => {
    imports++;
    return { id: 'doc-1', title: 'Policy' };
  }, async () => { throw new Error('Index quota used'); });
  assert.equal(imports, 1);
  assert.equal(result.imported.length, 1);
  assert.equal(result.indexed.length, 0);
  assert.equal(result.failures[0].documentId, 'doc-1');
  assert.match(result.failures[0].message, /imported, but indexing failed/);
});

test("account changes stop remaining requests and indexing under a different session", async () => {
  let current = true, imports = 0, indexes = 0;
  const result = await importDriveSelection(["file00001", "file00002"], async () => {
    imports++;
    current = false;
    return { id: 'doc-1', title: 'Policy' };
  }, async () => { indexes++; }, () => current);
  assert.equal(imports, 1);
  assert.equal(indexes, 0);
  assert.deepEqual(result.skipped, ['file00002']);
});

test("empty selections do not import or index anything", async () => {
  let calls = 0;
  const result = await importDriveSelection([], async () => { calls++; }, async () => { calls++; });
  assert.equal(calls, 0);
  assert.deepEqual(result, { imported: [], indexed: [], failures: [], skipped: [] });
});
