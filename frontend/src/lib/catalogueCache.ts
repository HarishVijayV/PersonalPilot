export interface CatalogueScope { userId: string | null; epoch: number }
export interface CatalogueEntry<T> { value: T; fetchedAt: number; expiresAt: number }

/** Short-lived catalogue metadata only; never tool results or authorization. */
export class CatalogueCache {
  private userId: string | null = null;
  private epoch = 0;
  private entries = new Map<string, CatalogueEntry<unknown>>();
  private pending = new Map<string, Promise<CatalogueEntry<unknown>>>();
  private clock: () => number;
  constructor(clock: () => number = Date.now) { this.clock = clock; }
  setUser(userId: string | null) {
    if (this.userId === userId) return;
    this.userId = userId;
    this.clear();
  }
  clear() { this.epoch++; this.entries.clear(); this.pending.clear(); }
  scope(): CatalogueScope { return { userId: this.userId, epoch: this.epoch }; }
  private current(scope: CatalogueScope) { return !!scope.userId && scope.userId === this.userId && scope.epoch === this.epoch; }
  peek<T>(scope: CatalogueScope, key: string): CatalogueEntry<T> | undefined {
    if (!this.current(scope)) return;
    const entry = this.entries.get(key);
    return entry && entry.expiresAt > this.clock() ? entry as CatalogueEntry<T> : undefined;
  }
  async get<T>(scope: CatalogueScope, key: string, loader: () => Promise<T>, force = false): Promise<CatalogueEntry<T>> {
    if (!this.current(scope)) throw new Error("Your session changed. Refresh this list.");
    const cached = !force && this.peek<T>(scope, key);
    if (cached) return cached;
    const running = this.pending.get(key);
    if (running) return running as Promise<CatalogueEntry<T>>;
    const request = loader().then((value) => {
      if (!this.current(scope)) throw new Error("The connection changed. Refresh this list.");
      const fetchedAt = this.clock(), entry = { value, fetchedAt, expiresAt: fetchedAt + 60_000 };
      if (this.entries.size >= 32 && !this.entries.has(key)) this.entries.delete(this.entries.keys().next().value!);
      this.entries.set(key, entry);
      return entry;
    });
    this.pending.set(key, request);
    try { return await request; }
    finally { if (this.pending.get(key) === request) this.pending.delete(key); }
  }
}
