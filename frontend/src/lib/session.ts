"use client";

import type { User } from "./api";

// Browser memory only. This is navigation state, never an authorization decision.
const EMPTY = { user: null, expired: false } as const;
type Snapshot = { user: User | null; expired: boolean };
let snapshot: Snapshot = EMPTY;
let checkedAt = 0;
let revision = 0;
let pending: Promise<User> | null = null;
let pendingRevision = -1;
const listeners = new Set<() => void>();

export const getSessionSnapshot = () => snapshot;
export const getServerSessionSnapshot = () => EMPTY;
export const getSessionRevision = () => revision;

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSessionUser(user: User) {
  revision++;
  checkedAt = Date.now();
  snapshot = { user, expired: false };
  listeners.forEach((listener) => listener());
}

export function clearSession() {
  revision++;
  checkedAt = 0;
  snapshot = { user: null, expired: true };
  listeners.forEach((listener) => listener());
}

export function currentUser(
  load: () => Promise<User>,
  force = false,
): Promise<User> {
  if (!force && snapshot.user && Date.now() - checkedAt < 60_000) {
    return Promise.resolve(snapshot.user);
  }
  if (pending && pendingRevision === revision) return pending;
  const startedAt = revision;
  pendingRevision = startedAt;
  const operation = Promise.resolve()
    .then(load)
    .then((user) => {
      // A request started before logout/account switching must not restore the old user.
      if (startedAt !== revision) {
        if (snapshot.user) return snapshot.user;
        throw new Error("The session changed while it was being checked");
      }
      setSessionUser(user);
      return user;
    })
    .finally(() => {
      if (pending === operation) pending = null;
    });
  pending = operation;
  return operation;
}
