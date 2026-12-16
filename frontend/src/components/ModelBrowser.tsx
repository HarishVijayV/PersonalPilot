"use client";

import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api";
import { loadCatalogue } from "@/lib/browserCatalogues";
import {
  button,
  input,
  ModelConfig,
  secondary,
  modelLabel,
  Spinner,
} from "./WorkspaceUI";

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
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [checkedAt, setCheckedAt] = useState("");
  const refresh = useCallback(
    async (force = true, signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      setSuccess("");
      try {
        const entry = await loadCatalogue<{ models: CatalogueModel[] }>(`models:${provider}`, () => request<{ models: CatalogueModel[] }>(`/settings/llm/catalogue?provider=${encodeURIComponent(provider)}`), force);
        const result = entry.value;
        if (signal?.aborted) return;
        setModels(result.models);
        setModel((value) =>
          result.models.some((item) => item.id === value) ? value : "",
        );
        setCheckedAt(new Date(entry.fetchedAt).toLocaleTimeString());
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
      if (!controller.signal.aborted) return refresh(false, controller.signal);
    });
    return () => controller.abort();
  }, [refresh]);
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
      window.dispatchEvent(new Event("careerlens:models-updated"));
      onSelected(selected.id);
      setSuccess(
        `${selected.name} passed chat and tool tests. Saved for Assistant, Resume and Privacy Lab on every device.`,
      );
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setTesting(false);
    }
  }
  return (
    <div className="mt-5 border-t border-[var(--border-subtle)] pt-5">
      <h3 className="text-sm font-semibold">Choose your model</h3>
      <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
        Choose from the live provider list, then test and save.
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
          {loading && <Spinner />}{loading ? "Loading models…" : "Refresh available models"}
        </button>
      </div>
      {!!models.length && (
        <>
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            {models.length} models listed
            {checkedAt && ` · checked ${checkedAt}`}.
          </p>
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
              {models.map((item) => (
                <option key={item.id} value={item.id}>
                  {modelLabel(item.label)}
                </option>
              ))}
            </select>
          </label>
          <button
            className={`${button} mt-4`}
            disabled={!model || testing || loading}
            onClick={() => void testAndUse()}
          >
            {testing && <Spinner />}{testing ? "Testing chat + tools…" : "Test & use this model"}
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
        account daily. If unavailable, the app tries other tested models with
        the same provider key, then configured backups.
      </p>
    </div>
  );
}
