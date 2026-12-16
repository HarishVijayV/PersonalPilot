"use client";
import { useCallback, useEffect, useState } from "react";

import AccessSettings from "@/components/AccessSettings";

import {
  Panel,
  Notice,
  ModelConfig,
  input,
  button,
  secondary,
} from "@/components/WorkspaceUI";
import { request } from "@/lib/api";

interface Integrations {
  github_client_id?: string;
  github_client_secret?: string;
  github_secret_configured?: boolean;
  github_redirect_uri?: string;
  google_client_id: string;
  google_client_secret?: string;
  google_picker_api_key: string;
  google_project_number: string;
  google_secret_configured?: boolean;
  google_redirect_uri?: string;
  local_masker_url: string;
  local_masker_token?: string;
  local_fallback_enabled: boolean;
  local_secret_configured?: boolean;
}
interface KeyRow {
  id: string;
  label: string;
  created_at: string;
}
export default function AdvancedSettings({ focusSection }: { focusSection?: "github" } = {}) {
  const [owner, setOwner] = useState<boolean | null>(null),
    [configs, setConfigs] = useState<ModelConfig[]>([]),
    [provider, setProvider] = useState("fireworks"),
    [apiKey, setApiKey] = useState(""),
    [configId, setConfigId] = useState(""),
    [catalogue, setCatalogue] = useState<{ id: string; label: string }[]>([]),
    [model, setModel] = useState(""),
    [name, setName] = useState("");

  const [origin, setOrigin] = useState("");
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [keys, setKeys] = useState<KeyRow[]>([]),
    [newToken, setNewToken] = useState("");
  const [integration, setIntegration] = useState<Integrations>({
    google_client_id: "",
    google_picker_api_key: "",
    google_project_number: "",
    local_masker_url: "",
    local_fallback_enabled: false,
  });
  const load = useCallback(async () => {
    const data = await request<{
      can_manage: boolean;
      configurations: ModelConfig[];
    }>("/settings/llm");
    setOwner(data.can_manage);
    setConfigs(data.configurations);
    if (data.can_manage)
      setIntegration(await request<Integrations>("/settings/integrations"));
    setKeys(await request<KeyRow[]>("/mcp-keys"));
  }, []);
  useEffect(() => {
    Promise.resolve()
      .then(() => {
        setOrigin(window.location.origin);
        return load();
      })
      .catch((e) => setMessage(e.message));
  }, [load]);
  useEffect(() => {
    if (focusSection === "github" && owner) {
      document.getElementById("github-oauth-setup")?.scrollIntoView({ block: "start" });
    }
  }, [focusSection, owner]);
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await work();
      window.dispatchEvent(new Event("careerlens:models-updated"));
      setMessage(success);
      await load();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function listModels() {
    setBusy(true);
    try {
      const data = await request<{ models: { id: string; label: string }[] }>(
        "/settings/llm/catalogue",
        {
          method: "POST",
          body: JSON.stringify({
            provider,
            api_key: apiKey || null,
            config_id: configId || null,
          }),
        },
      );
      setCatalogue(data.models);
      setModel("");
      setMessage(
        `${data.models.length} models listed. Availability does not mean free usage. Save and test one.`,
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const change = (key: keyof Integrations, value: string | boolean) =>
    setIntegration((prev) => ({ ...prev, [key]: value }));
  return (
    <>
      {owner && (
        <div className="mb-6">
          <AccessSettings />
        </div>
      )}
      {message && <Notice>{message}</Notice>}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {owner && (
          <>
            <Panel title="1. Choose and test your reasoning model">
              <div className="space-y-3">
                <label className="block text-sm">
                  Provider
                  <select
                    className={input}
                    value={provider}
                    onChange={(e) => {
                      setProvider(e.target.value);
                      setCatalogue([]);
                      setModel("");
                      setConfigId("");
                    }}
                  >
                    <option value="fireworks">Fireworks</option>
                    <option value="openai">OpenAI</option>
                  </select>
                </label>
                <label className="block text-sm">
                  Reuse a saved key
                  <select
                    className={input}
                    value={configId}
                    onChange={(e) => setConfigId(e.target.value)}
                  >
                    <option value="">
                      Use entered key or server environment
                    </option>
                    {configs
                      .filter((c) => c.provider === provider)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="block text-sm">
                  API key
                  <input
                    type="password"
                    autoComplete="off"
                    className={input}
                    placeholder="Leave blank to reuse a configured key"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                  />
                </label>
                <button
                  disabled={busy}
                  className={secondary}
                  onClick={listModels}
                >
                  Refresh available models
                </button>
                <label className="block text-sm">
                  Available model
                  <select
                    className={input}
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    <option value="">Choose from the live catalogue</option>
                    {catalogue.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — {m.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  Connection name
                  <input
                    className={input}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="My primary model"
                  />
                </label>
                <button
                  disabled={busy || !model || !name}
                  className={button}
                  onClick={() =>
                    action(async () => {
                      await request("/settings/llm", {
                        method: "POST",
                        body: JSON.stringify({
                          name,
                          model,
                          provider,
                          api_key: apiKey || null,
                          config_id: configId || null,
                        }),
                      });
                      setApiKey("");
                    }, "Saved. Run the chat + function-call test next.")
                  }
                >
                  Save connection
                </button>
                <p className="text-xs text-[var(--text-muted)]">
                  Model changes can still happen after testing. A tested,
                  approved backup is tried when the primary fails. Provider
                  credits and quotas apply.
                </p>
              </div>
            </Panel>
            <Panel title="2. Activate tested connections">
              <div className="space-y-4">
                {!configs.length && (
                  <p className="text-sm">No connections yet.</p>
                )}
                {configs.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-[var(--border-subtle)] p-3"
                  >
                    <div className="font-medium">
                      {c.name} {c.is_primary && "· Primary"}{" "}
                      {c.backup_priority > 0 && "· Backup"}
                    </div>
                    <p className="break-all text-xs text-[var(--text-muted)]">
                      {c.provider} / {c.model}
                    </p>
                    <p className="my-2 text-xs">
                      {c.tested_at && c.tool_test_passed
                        ? `Both tests passed ${new Date(c.tested_at).toLocaleString()}`
                        : "Needs testing"}
                    </p>
                    {c.last_error && (
                      <p className="mb-2 text-xs text-red-600">
                        {c.last_error}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={busy}
                        className={secondary}
                        onClick={() =>
                          action(
                            () =>
                              request(`/settings/llm/${c.id}/test`, {
                                method: "POST",
                              }),
                            "Chat and function-call tests passed.",
                          )
                        }
                      >
                        Test chat + tools
                      </button>
                      {["primary", "backup"].map((mode) => (
                        <button
                          key={mode}
                          disabled={busy || !c.tested_at || !c.tool_test_passed}
                          className={secondary}
                          onClick={() =>
                            action(
                              () =>
                                request(`/settings/llm/${c.id}/activate`, {
                                  method: "POST",
                                  body: JSON.stringify({ mode }),
                                }),
                              `Activated as ${mode}.`,
                            )
                          }
                        >
                          Use as {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Google OAuth configuration">
              <div className="space-y-3">
                <p className="text-xs text-[var(--text-muted)]">
                  Enable Google Drive, Docs, Sheets, Gmail, People, Calendar and
                  Picker APIs in your own Google Cloud project. Add test users
                  while the consent app is in Testing. Gmail test grants can
                  expire after seven days.
                </p>
                <label className="block text-sm">
                  OAuth client ID
                  <input
                    className={input}
                    value={integration.google_client_id}
                    onChange={(e) => change("google_client_id", e.target.value)}
                  />
                </label>
                <label className="block text-sm">
                  OAuth client secret
                  <input
                    type="password"
                    autoComplete="off"
                    className={input}
                    placeholder={
                      integration.google_secret_configured
                        ? "Configured; leave blank to keep"
                        : "Enter client secret"
                    }
                    value={integration.google_client_secret || ""}
                    onChange={(e) =>
                      change("google_client_secret", e.target.value)
                    }
                  />
                </label>
                <label className="block text-sm">
                  Picker API key
                  <input
                    className={input}
                    value={integration.google_picker_api_key}
                    onChange={(e) =>
                      change("google_picker_api_key", e.target.value)
                    }
                  />
                </label>
                <label className="block text-sm">
                  Google project number
                  <input
                    className={input}
                    value={integration.google_project_number}
                    onChange={(e) =>
                      change("google_project_number", e.target.value)
                    }
                  />
                </label>
                <p className="break-all text-xs">
                  Authorized redirect URI:{" "}
                  <code>{integration.google_redirect_uri}</code>
                </p>
                <p className="text-xs">
                  Restrict the Picker browser key to this website’s origin and
                  Google Picker API.
                </p>
                <button
                  disabled={busy}
                  className={button}
                  onClick={() =>
                    action(
                      () =>
                        request("/settings/integrations", {
                          method: "PUT",
                          body: JSON.stringify(integration),
                        }),
                      "Google settings saved. Connect your personal account from Documents or Applications.",
                    )
                  }
                >
                  Save integration settings
                </button>
              </div>
            </Panel>
            <div id="github-oauth-setup" className="scroll-mt-24"><Panel title="GitHub sign-in setup">
              <p className="mb-3 text-xs leading-6 text-[var(--text-secondary)]">
                Owner setup, once for this app. Add the credentials of a GitHub OAuth App below. Users can then sign in to GitHub from its integration card and choose repositories. This is separate from Vercel deployments and PersonalPilot’s optional MCP access keys.
              </p>
              <label className="block text-sm">
                Client ID
                <input
                  className={input + " mt-1 mb-3"}
                  value={integration.github_client_id || ""}
                  onChange={(event) =>
                    change("github_client_id", event.target.value)
                  }
                />
              </label>
              <label className="block text-sm">
                Client secret
                <input
                  type="password"
                  autoComplete="off"
                  className={input + " mt-1 mb-3"}
                  value={integration.github_client_secret || ""}
                  placeholder={
                    integration.github_secret_configured
                      ? "Configured; leave blank to keep"
                      : "Enter client secret"
                  }
                  onChange={(event) =>
                    change("github_client_secret", event.target.value)
                  }
                />
              </label>
              <p className="mb-4 break-all text-xs">
                Callback: <code>{integration.github_redirect_uri}</code>
              </p>
              <button
                className={button}
                disabled={busy}
                onClick={() =>
                  void action(
                    () =>
                      request("/settings/integrations", {
                        method: "PUT",
                        body: JSON.stringify(integration),
                      }),
                    "GitHub app settings saved.",
                  )
                }
              >
                Save GitHub settings
              </button>
            </Panel></div>
            <Panel title="Masking model & laptop fallback">
              <div className="space-y-3">
                <p className="text-sm">
                  The deployed Modal masker is tried first. A configured laptop
                  fallback must be online and reachable through its
                  authenticated HTTPS tunnel.
                </p>
                <label className="flex gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={integration.local_fallback_enabled}
                    onChange={(e) =>
                      change("local_fallback_enabled", e.target.checked)
                    }
                  />
                  Enable laptop fallback
                </label>
                <label className="block text-sm">
                  Laptop model URL
                  <input
                    className={input}
                    value={integration.local_masker_url}
                    onChange={(e) => change("local_masker_url", e.target.value)}
                    placeholder="https://…trycloudflare.com"
                  />
                </label>
                <label className="block text-sm">
                  Bridge authentication token
                  <input
                    type="password"
                    className={input}
                    value={integration.local_masker_token || ""}
                    onChange={(e) =>
                      change("local_masker_token", e.target.value)
                    }
                    placeholder={
                      integration.local_secret_configured
                        ? "Configured; leave blank to keep"
                        : "Private bridge token"
                    }
                  />
                </label>
                <button
                  disabled={busy}
                  className={button}
                  onClick={() =>
                    action(
                      () =>
                        request("/settings/integrations", {
                          method: "PUT",
                          body: JSON.stringify(integration),
                        }),
                      "Fallback settings saved. Test from Privacy lab.",
                    )
                  }
                >
                  Save fallback
                </button>
                <a href="/privacy" className="ml-3 text-sm underline">
                  Test model
                </a>
              </div>
            </Panel>
          </>
        )}
        <Panel title="Use PersonalPilot from another AI app">
          <p className="mb-3 text-sm">
            Optional: connect a compatible MCP client to your reviewed document search and public job search in PersonalPilot. You do not need this to connect Google or GitHub. Each read-only key is limited to your account.
          </p>
          <p className="mb-3 break-all text-xs">
            Streamable HTTP URL: <code>{origin}/api/mcp</code>
          </p>
          <button
            disabled={busy}
            className={button}
            onClick={() =>
              action(async () => {
                const r = await request<{ token: string }>("/mcp-keys", {
                  method: "POST",
                });
                setNewToken(r.token);
              }, "MCP key created. Copy it before leaving this page.")
            }
          >
            Create PersonalPilot access key
          </button>
          {newToken && (
            <div className="mt-3">
              <label className="text-xs">
                PersonalPilot access token (shown once)
                <input
                  readOnly
                  type="password"
                  className={input}
                  value={newToken}
                />
              </label>
              <button
                className={secondary + " mt-2"}
                onClick={() =>
                  navigator.clipboard
                    .writeText(newToken)
                    .then(() => setMessage("Copied MCP token."))
                }
              >
                Copy token
              </button>
            </div>
          )}
          <div className="mt-4 space-y-2">
            {keys.map((k) => (
              <div
                key={k.id}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span>
                  {k.label} · {new Date(k.created_at).toLocaleDateString()}
                </span>
                <button
                  className={secondary}
                  onClick={() =>
                    action(
                      () => request(`/mcp-keys/${k.id}`, { method: "DELETE" }),
                      "MCP key revoked.",
                    )
                  }
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
          <details className="mt-3 text-xs text-[var(--text-muted)]"><summary className="cursor-pointer">MCP client authentication</summary><p className="mt-2 leading-6">In your external MCP client, send this token as <code>Authorization: Bearer &lt;token&gt;</code>. It is a PersonalPilot key, not a GitHub token.</p></details>
        </Panel>
      </div>
      {busy && <Notice>Working… connection tests can take a minute.</Notice>}
    </>
  );
}
