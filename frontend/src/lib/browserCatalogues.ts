"use client";
import { CatalogueCache } from "./catalogueCache";
import { getSessionSnapshot, subscribeSession } from "./session";

let cache: CatalogueCache | undefined;
function browserCache() {
  if (typeof window === "undefined") return;
  if (!cache) {
    cache = new CatalogueCache();
    cache.setUser(getSessionSnapshot().user?.id || null);
    subscribeSession(() => cache?.setUser(getSessionSnapshot().user?.id || null));
    const clear = () => cache?.clear();
    window.addEventListener("personalpilot:connections-updated", clear);
    window.addEventListener("careerlens:models-updated", clear);
    window.addEventListener("personalpilot:documents-updated", clear);
  }
  return cache;
}
export async function loadCatalogue<T>(key: string, loader: () => Promise<T>, force = false) {
  const store = browserCache();
  if (!store) throw new Error("Open this list in your browser.");
  return store.get(store.scope(), key, loader, force);
}
