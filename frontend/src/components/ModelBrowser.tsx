"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { request } from "@/lib/api";
import { button, input, ModelConfig, secondary } from "./WorkspaceUI";

interface CatalogueModel {
  id: string;
  label: string;
  tool_support?: boolean | null;
}

export default function ModelBrowser({
  onSelected,
}: {
  onSelected: (id: string) => void;
}) {
  const [provider, setProvider] = useState("fireworks");
  const [models, setModels] = useState<CatalogueModel[]>([]);
  const [model, setModel] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [checkedAt, setCheckedAt] = useState("");
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      setSuccess("");
      try {
        const result = await request<{ models: CatalogueModel[] }>(
          `/settings/llm/catalogue?provider=${encodeURIComponent(provider)}`,
          { signal },
        );
        if (signal?.aborted) return;
        setModels(result.models);
        setModel((value) =>
          result.models.some((item) => item.id === value) ? value : "",
        );
        setCheckedAt(new Date().toLocaleTimeString());
      } catch (failure) {
        if (signal?.aborted) return;
        setModels([]);
        setModel("");
        setCheckedAt("");
        setError((failure as Error).message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [provider],
  );
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return refresh(controller.signal);
    });
    return () => controller.abort();
  }, [refresh]);
  const visible = useMemo(
    () =>
      models.filter((item) =>
        `${item.label} ${item.id}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [models, search],
  );
  async function testAndUse() {
    setTesting(true);
    setError("");
    setSuccess("");
    try {
      const selected = await request<ModelConfig>(
        "/settings/llm/test-selection",
        {
          method: "POST",
          body: JSON.stringify({ provider, model }),
        },
      );
      const identity = await request<{ user_id: string }>("/settings/llm");
      try {
        window.localStorage.setItem(
          `careerlens:model:${identity.user_id}`,
          selected.id,
        );
      } catch {
        /* The current selection works even without browser storage. */
      }
      window.dispatchEvent(new Event("careerlens:models-updated"));
      onSelected(selected.id);
      setSuccess(
        `${selected.name} passed chat and tool tests. Selected for your chats.`,
      );
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setTesting(false);
    }
  }
  return (
    <div className="mt-5 border-t border-[var(--border-subtle)] pt-5">
      <h3 className="text-sm font-semibold">Browse available models</h3>
      <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
        Refresh the provider list, choose a model, then test and use it.
        Available to every signed-in user.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="block text-xs font-medium">
          Provider
          <select
            className={`${input} mt-1`}
            value={provider}
            disabled={testing || loading}
            onChange={(event) => {
              setProvider(event.target.value);
              setModels([]);
              setModel("");
              setSearch("");
              setCheckedAt("");
            }}
          >
            <option value="fireworks">Fireworks</option>
            <option value="openai">OpenAI</option>
          </select>
        </label>
        <button
          className={`${secondary} self-end`}
          disabled={loading || testing}
          onClick={() => void refresh()}
        >
          {loading ? "Loading models…" : "Refresh available models"}
        </button>
      </div>
      {!!models.length && (
        <>
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            {models.length} models listed
            {checkedAt && ` · checked ${checkedAt}`}.
          </p>
          <label className="mt-3 block text-xs font-medium">
            Search models
            <input
              className={`${input} mt-1`}
              value={search}
              disabled={testing}
              placeholder="Search by model name"
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="mt-3 block text-xs font-medium">
            Available model
            <select
              className={`${input} mt-1`}
              value={model}
              disabled={testing || loading}
              onChange={(event) => {
                setModel(event.target.value);
                setSuccess("");
              }}
            >
              <option value="">Choose a model to test</option>
              {!!model && !visible.some((item) => item.id === model) && (
                <option value={model}>
                  {models.find((item) => item.id === model)?.label || model}
                </option>
              )}
              {visible.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label} · {item.id}
                </option>
              ))}
            </select>
          </label>
          {!visible.length && (
            <p className="mt-2 text-xs">No models match your search.</p>
          )}
          <button
            className={`${button} mt-4`}
            disabled={!model || testing || loading}
            onClick={() => void testAndUse()}
          >
            {testing ? "Testing chat + tools…" : "Test & use this model"}
          </button>
        </>
      )}
      {!loading && !error && !models.length && (
        <p className="mt-3 text-xs">
          This provider returned no eligible models.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="mt-3 text-sm text-[var(--accent)]">
          {success}
        </p>
      )}
      <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">
        Listed does not mean free or guaranteed access. Each test makes two
        short provider calls; credits and quotas apply. Up to 10 tests per
        account daily. Your selection keeps the workspace default unchanged.
      </p>
    </div>
  );
}
