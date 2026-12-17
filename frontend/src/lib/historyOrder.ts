export interface ActivityItem { id: string; updated_at?: string; created_at?: string }
export function latestFirst<T extends ActivityItem>(items: readonly T[]): T[] {
  const time = (item: T) => Date.parse(item.updated_at || item.created_at || "") || 0;
  return [...items].sort((a, b) => time(b) - time(a) || a.id.localeCompare(b.id));
}
export function unsavedRecents<T extends ActivityItem>(recent: readonly T[], saved: readonly { source_id: string }[]): T[] {
  const sources = new Set(saved.map((item) => item.source_id));
  return latestFirst(recent.filter((item) => !sources.has(item.id)));
}
