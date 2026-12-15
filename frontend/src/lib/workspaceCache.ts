export type WorkspaceScope = {
  userId: string | null;
  epoch: number;
  mode: string;
};
export class WorkspaceCache {
  private userId: string | null = null;
  private epoch = 0;
  private values = new Map<string, unknown>();
  private listeners = new Map<string, Set<() => void>>();
  setUser(userId: string | null) {
    if (this.userId === userId) return;
    this.userId = userId;
    this.epoch++;
    this.values.clear();
    this.listeners.forEach((group) => group.forEach((notify) => notify()));
  }
  scope(mode: string): WorkspaceScope {
    return { userId: this.userId, epoch: this.epoch, mode };
  }
  private current(scope: WorkspaceScope) {
    return (
      !!scope.userId &&
      scope.userId === this.userId &&
      scope.epoch === this.epoch
    );
  }
  private key(scope: WorkspaceScope, field: string) {
    return `${scope.epoch}:${scope.userId}:${scope.mode}:${field}`;
  }
  read<T>(scope: WorkspaceScope, field: string, fallback: T): T {
    const key = this.key(scope, field);
    return this.current(scope) && this.values.has(key)
      ? (this.values.get(key) as T)
      : fallback;
  }
  write<T>(
    scope: WorkspaceScope,
    field: string,
    value: T | ((previous: T) => T),
    fallback: T,
  ) {
    if (!this.current(scope)) return;
    const key = this.key(scope, field),
      previous = this.read(scope, field, fallback);
    const next =
      typeof value === "function"
        ? (value as (previous: T) => T)(previous)
        : value;
    if (Object.is(previous, next)) return;
    this.values.set(key, next);
    this.listeners.get(key)?.forEach((notify) => notify());
  }
  subscribe(scope: WorkspaceScope, field: string, notify: () => void) {
    const key = this.key(scope, field);
    let group = this.listeners.get(key);
    if (!group) {
      group = new Set();
      this.listeners.set(key, group);
    }
    group.add(notify);
    return () => {
      group.delete(notify);
      if (!group.size) this.listeners.delete(key);
    };
  }
}
