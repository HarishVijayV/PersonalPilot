import test from "node:test";
import assert from "node:assert/strict";
import { CatalogueCache } from "../src/lib/catalogueCache.ts";

test("fresh metadata is reused, expires after one minute, and supports forced refresh", async () => {
  let now = 1000, calls = 0;
  const cache = new CatalogueCache(() => now); cache.setUser("a");
  const scope = cache.scope(), load = async () => ++calls;
  assert.equal((await cache.get(scope, "models:fireworks", load)).value, 1);
  now = 2000;
  assert.equal((await cache.get(scope, "models:fireworks", load)).fetchedAt, 1000);
  assert.equal(calls, 1);
  assert.equal((await cache.get(scope, "models:fireworks", load, true)).value, 2);
  now = 62_001;
  assert.equal((await cache.get(scope, "models:fireworks", load)).value, 3);
});
test("concurrent views share one request and workspace/provider keys stay separate", async () => {
  const cache = new CatalogueCache(); cache.setUser("a");
  const scope = cache.scope(); let finish, calls = 0;
  const response = new Promise((resolve) => { finish = resolve; });
  const load = () => { calls++; return response; };
  const one = cache.get(scope, "tools:assistant", load), two = cache.get(scope, "tools:assistant", load);
  finish("assistant tools");
  assert.deepEqual(await one, await two); assert.equal(calls, 1);
  assert.equal(cache.peek(scope, "tools:privacy"), undefined);
  assert.equal(cache.peek(scope, "models:fireworks"), undefined);
});
test("logout and same-user re-login reject stale completions and isolate accounts", async () => {
  const cache = new CatalogueCache(); cache.setUser("a");
  const old = cache.scope(); let finish;
  const pending = cache.get(old, "tools:assistant", () => new Promise((resolve) => { finish = resolve; }));
  cache.setUser(null); cache.setUser("a"); finish("old access");
  await assert.rejects(pending, /changed/);
  assert.equal(cache.peek(cache.scope(), "tools:assistant"), undefined);
  await cache.get(cache.scope(), "tools:assistant", async () => "new access");
  cache.setUser("b");
  assert.equal(cache.peek(cache.scope(), "tools:assistant"), undefined);
});
test("connection changes invalidate stored metadata and pending stale grants", async () => {
  const cache = new CatalogueCache(); cache.setUser("a"); let finish;
  const pending = cache.get(cache.scope(), "tools:assistant", () => new Promise((resolve) => { finish = resolve; }));
  cache.clear(); finish("disconnected grant from old response");
  await assert.rejects(pending, /changed/);
  assert.equal((await cache.get(cache.scope(), "tools:assistant", async () => "current grants")).value, "current grants");
});
