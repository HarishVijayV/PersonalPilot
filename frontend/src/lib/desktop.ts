"use client";
import { useEffect, useState } from "react";

declare global {
  interface Window {
    personalPilotDesktop?: {
      signIn: () => Promise<void>;
      retry: () => Promise<void>;
      finishSignIn: () => Promise<boolean>;
    };
  }
}

export function useDesktopTicket() {
  const [ticket, setTicket] = useState("");
  useEffect(() => {
    void Promise.resolve().then(() => {
      const value =
        new URLSearchParams(window.location.search).get("desktop_ticket") || "";
      if (/^[A-Za-z0-9_-]{43}$/.test(value)) setTicket(value);
    });
  }, []);
  return ticket;
}
