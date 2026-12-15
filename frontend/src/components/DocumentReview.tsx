"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { Panel, Notice, input, button, secondary } from "./WorkspaceUI";
interface Detail {
  id: string;
  title: string;
  source: string;
  text: string;
  masked_text: string;
}
export default function DocumentReview({
  id,
  onClose,
  onSaved,
}: {
  id: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<Detail | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [names, setNames] = useState(""),
    [savedImageText, setSavedImageText] = useState("");
  async function open(documentId: string) {
    const row = await request<Detail>(`/documents/${documentId}`);
    setSelected(row);
    setSavedImageText(row.text);
  }
  useEffect(() => {
    void request<Detail>(`/documents/${id}`)
      .then((row) => {
        setSelected(row);
        setSavedImageText(row.text);
      })
      .catch((error) => setMessage(error.message));
  }, [id]);
  async function action(work: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await work();
      setMessage(success);
      onSaved();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-5">
      {message && <Notice>{message}</Notice>}
      {selected && (
        <div className="mt-6">
          <Panel title={`Privacy review · ${selected.title}`}>
            <p className="mb-3 text-sm">
              Contact masking finds known profile names, emails and phones.
              Review all other sensitive content yourself. Replace exact
              sensitive spans with labels such as [PERSON_NAME_1] or [SALARY_1];
              keep ordinary text unchanged.
            </p>
            {selected.source === "image_ocr" && (
              <div className="mb-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-sunken)] p-3">
                <p className="text-xs leading-6">
                  Text was extracted from your image inside the workspace. Check
                  names and numbers against your image. Save corrections before
                  reviewing masking; corrections reset approval and the search
                  index. Image pixels are not sent to the reasoning model.
                </p>
                <button
                  className={secondary + " mt-2"}
                  disabled={
                    busy ||
                    selected.text === savedImageText ||
                    !selected.text?.trim()
                  }
                  onClick={() =>
                    action(async () => {
                      await request(`/documents/${selected.id}/image-text`, {
                        method: "PATCH",
                        body: JSON.stringify({ text: selected.text }),
                      });
                      await request(`/documents/${selected.id}/index`, {
                        method: "POST",
                      });
                      await open(selected.id);
                    }, "Corrected text saved and indexed. Review masking for Lab.")
                  }
                >
                  Save corrected text
                </button>
              </div>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm">
                {selected.source === "image_ocr"
                  ? "Extracted image text · editable"
                  : "Original"}
                <textarea
                  readOnly={selected.source !== "image_ocr"}
                  className={input + " mt-1 font-mono text-xs"}
                  rows={14}
                  value={selected.text || ""}
                  onChange={(e) =>
                    setSelected({ ...selected, text: e.target.value })
                  }
                />
              </label>
              <label className="text-sm">
                Masked version for Privacy Lab
                <textarea
                  className={input + " mt-1 font-mono text-xs"}
                  rows={14}
                  value={selected.masked_text || ""}
                  onChange={(e) =>
                    setSelected({ ...selected, masked_text: e.target.value })
                  }
                />
              </label>
            </div>
            <label className="mt-3 block text-sm">
              Additional full names (comma-separated)
              <input
                className={input}
                value={names}
                onChange={(e) => setNames(e.target.value)}
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                disabled={
                  busy ||
                  (selected.source === "image_ocr" &&
                    selected.text !== savedImageText)
                }
                className={button}
                onClick={() =>
                  action(
                    () =>
                      request(`/documents/${selected.id}/approve`, {
                        method: "POST",
                        body: JSON.stringify({
                          masked_text: selected.masked_text,
                          known_names: names
                            .split(",")
                            .map((n) => n.trim())
                            .filter(Boolean),
                        }),
                      }),
                    "Privacy review approved. Privacy Lab can use its masked excerpts.",
                  )
                }
              >
                Approve reviewed masking
              </button>
              <button
                disabled={
                  busy ||
                  (selected.text?.length || 0) > 1800 ||
                  (selected.source === "image_ocr" &&
                    selected.text !== savedImageText)
                }
                className={secondary}
                onClick={() =>
                  action(async () => {
                    const r = await request<{
                      valid: boolean;
                      masked_text: string;
                      message: string;
                    }>("/privacy/preview", {
                      method: "POST",
                      body: JSON.stringify({
                        text: selected.text,
                        known_names: names
                          .split(",")
                          .map((n) => n.trim())
                          .filter(Boolean),
                      }),
                    });
                    if (!r.valid) throw new Error(r.message);
                    setSelected({ ...selected, masked_text: r.masked_text });
                  }, "Model proposal ready. Check it before approval.")
                }
              >
                Suggest masking with Qwen · max 1,800 characters
              </button>
              <button className={secondary} onClick={onClose}>
                Close review
              </button>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
