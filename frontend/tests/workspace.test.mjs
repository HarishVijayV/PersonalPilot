import test from "node:test";
import assert from "node:assert/strict";
import { WorkspaceCache } from "../src/lib/workspaceCache.ts";
test("a background masking completion survives route unmount and remount", async () => {
  const cache = new WorkspaceCache();
  cache.setUser("user-a");
  const original = cache.scope("private");
  cache.write(original, "masking", true, false);
  let wake;
  const response = new Promise((resolve) => (wake = resolve));
  const work = response.then((preview) => {
    cache.write(original, "preview", preview, null);
    cache.write(original, "masking", false, false);
  });
  // No view is subscribed while the user visits another route.
  wake({ masked_text: "Hello [PERSON_NAME_1]" });
  await work;
  const remounted = cache.scope("private");
  assert.equal(cache.read(remounted, "masking", false), false);
  assert.deepEqual(cache.read(remounted, "preview", null), {
    masked_text: "Hello [PERSON_NAME_1]",
  });
  assert.equal(cache.read(cache.scope("standard"), "preview", null), null);
});
test("logout clears private state and ignores late completions, including same-user re-login", () => {
  const cache = new WorkspaceCache();
  cache.setUser("user-a");
  const old = cache.scope("private");
  cache.write(old, "preview", "private", null);
  cache.setUser(null);
  cache.setUser("user-a");
  cache.write(old, "preview", "late private result", null);
  assert.equal(cache.read(cache.scope("private"), "preview", null), null);
  cache.setUser("user-b");
  assert.equal(cache.read(cache.scope("private"), "preview", null), null);
});
