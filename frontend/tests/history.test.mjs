import test from "node:test";
import assert from "node:assert/strict";
import { latestFirst, unsavedRecents } from "../src/lib/historyOrder.ts";

test("saved sources never appear twice in Recents", () => {
  const recent = [{ id: "one", updated_at: "2026-12-01T10:00:00Z" }, { id: "two", updated_at: "2026-12-02T10:00:00Z" }];
  assert.deepEqual(unsavedRecents(recent, [{ source_id: "two" }]).map((row) => row.id), ["one"]);
  assert.equal(recent.length, 2);
});
test("unsaved older chats return in activity order rather than removal order", () => {
  const rows = [{ id: "older", updated_at: "2024-01-01T10:00:00Z" }, { id: "newer", updated_at: "2026-12-17T10:00:00Z" }];
  assert.deepEqual(unsavedRecents(rows, []).map((row) => row.id), ["newer", "older"]);
});
test("activity overrides bookmark creation time and timezone offsets are respected", () => {
  const rows = [{ id: "a", created_at: "2026-12-17T23:00:00Z", updated_at: "2026-12-01T10:00:00Z" }, { id: "b", updated_at: "2026-12-01T16:00:01+05:30" }];
  assert.deepEqual(latestFirst(rows).map((row) => row.id), ["b", "a"]);
});
