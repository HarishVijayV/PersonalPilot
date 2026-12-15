"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { Panel, Notice, button } from "./WorkspaceUI";
export default function AccessSettings() {
  const [access, setAccess] = useState<{
      registration_open: boolean;
      users: number;
      max_users: number;
    } | null>(null),
    [message, setMessage] = useState("");
  useEffect(() => {
    request<NonNullable<typeof access>>("/settings/access")
      .then(setAccess)
      .catch((e) => setMessage(e.message));
  }, []);
  return (
    <Panel title="Workspace access">
      {access && (
        <>
          <p className="mb-3 text-sm">
            {access.users} of {access.max_users} account slots used. New users
            get their own documents and Google connection.
          </p>
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={access.registration_open}
              onChange={(e) =>
                setAccess({ ...access, registration_open: e.target.checked })
              }
            />
            Allow new accounts
          </label>
          <button
            className={button + " mt-3"}
            onClick={async () => {
              try {
                await request("/settings/access", {
                  method: "PUT",
                  body: JSON.stringify({
                    registration_open: access.registration_open,
                  }),
                });
                setMessage("Registration setting saved.");
              } catch (e) {
                setMessage((e as Error).message);
              }
            }}
          >
            Save access setting
          </button>
        </>
      )}
      {message && <Notice>{message}</Notice>}
    </Panel>
  );
}
