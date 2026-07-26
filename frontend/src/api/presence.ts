import { api } from "./client";

export function sendHeartbeat() {
  return api<{ ok: boolean; counted: boolean }>("/api/v1/presence/heartbeat", {
    method: "POST",
  });
}

export function leavePresence() {
  return api<{ ok: boolean }>("/api/v1/presence/leave", { method: "POST" });
}
