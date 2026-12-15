"use client";
import { useCallback, useRef, useSyncExternalStore } from "react";
import {
  getSessionSnapshot,
  getServerSessionSnapshot,
  subscribeSession,
} from "./session";
import { WorkspaceCache } from "./workspaceCache";

let cache: WorkspaceCache | undefined;
function browserCache() {
  if (typeof window === "undefined") return undefined;
  if (!cache) {
    cache = new WorkspaceCache();
    cache.setUser(getSessionSnapshot().user?.id || null);
    subscribeSession(() =>
      cache?.setUser(getSessionSnapshot().user?.id || null),
    );
  }
  return cache;
}
export function useWorkspaceState<T>(
  mode: string,
  field: string,
  initial: T,
): [T, (value: T | ((previous: T) => T)) => void] {
  const identity = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSessionSnapshot,
  );
  const store = browserCache(),
    scope = store?.scope(mode) || {
      userId: identity.user?.id || null,
      epoch: 0,
      mode,
    };
  const fallback = useRef(initial).current;
  const { userId, epoch } = scope;
  const subscribe = useCallback(
    (notify: () => void) =>
      store?.subscribe({ userId, epoch, mode }, field, notify) || (() => {}),
    [store, userId, epoch, mode, field],
  );
  const read = useCallback(
    () => store?.read({ userId, epoch, mode }, field, fallback) ?? fallback,
    [store, userId, epoch, mode, field, fallback],
  );
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  const set = useCallback(
    (next: T | ((previous: T) => T)) =>
      store?.write({ userId, epoch, mode }, field, next, fallback),
    [store, userId, epoch, mode, field, fallback],
  );
  return [value, set];
}
