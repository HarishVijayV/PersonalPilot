import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  clearSession,
  currentUser,
  getServerSessionSnapshot,
  getSessionSnapshot,
  setSessionUser,
  subscribeSession,
} from "../src/lib/session.ts";

const user = { id: "first", email: "first@example.com", role: "user" };
beforeEach(() => clearSession());

test("verified identity is available synchronously across navigation without another request", async () => {
  let calls = 0;
  const load = async () => {
    calls++;
    return user;
  };
  await currentUser(load);
  assert.equal(getSessionSnapshot().user, user);
  await currentUser(load);
  await currentUser(load);
  assert.equal(calls, 1);
});

test("simultaneous pages share one verification request", async () => {
  let finish,
    calls = 0;
  const load = () => {
    calls++;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  const first = currentUser(load);
  const second = currentUser(load);
  await Promise.resolve();
  assert.equal(calls, 1);
  finish(user);
  assert.deepEqual(await Promise.all([first, second]), [user, user]);
});

test("a stale check revalidates in background while the current user remains visible", async () => {
  setSessionUser(user);
  const originalNow = Date.now;
  const later = originalNow() + 61_000;
  Date.now = () => later;
  try {
    let finish;
    const operation = currentUser(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await Promise.resolve();
    assert.equal(getSessionSnapshot().user, user);
    const updated = { ...user, role: "superadmin" };
    finish(updated);
    await operation;
    assert.equal(getSessionSnapshot().user.role, "superadmin");
  } finally {
    Date.now = originalNow;
  }
});

test("a network failure does not discard the last verified identity", async () => {
  setSessionUser(user);
  await assert.rejects(
    currentUser(async () => {
      throw new Error("offline");
    }, true),
  );
  assert.equal(getSessionSnapshot().user, user);
  assert.equal(getSessionSnapshot().expired, false);
});

test("logout clears cached identity and a late response cannot restore it", async () => {
  let finish;
  const operation = currentUser(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await Promise.resolve();
  clearSession();
  finish(user);
  await assert.rejects(operation, /session changed/);
  assert.equal(getSessionSnapshot().user, null);
  assert.equal(getSessionSnapshot().expired, true);
});

test("switching accounts cannot be overwritten by an older verification", async () => {
  let finish;
  const operation = currentUser(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await Promise.resolve();
  const other = { id: "second", email: "second@example.com", role: "user" };
  setSessionUser(other);
  finish(user);
  assert.equal(await operation, other);
  assert.equal(getSessionSnapshot().user, other);
});

test("sign-in and expiration notify all mounted shells, but server rendering never shares identity", () => {
  let changes = 0;
  const unsubscribe = subscribeSession(() => changes++);
  setSessionUser(user);
  assert.equal(getServerSessionSnapshot().user, null);
  clearSession();
  assert.equal(changes, 2);
  unsubscribe();
  setSessionUser(user);
  assert.equal(changes, 2);
});
