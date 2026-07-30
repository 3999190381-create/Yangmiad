import { useEffect, useRef } from "react";
import { leavePresence, sendHeartbeat } from "../api/presence";
import { useAuth } from "../context/AuthContext";
import { isStaff } from "../lib/roles";

const INTERVAL_MS = 25_000;

/** 正式参与者页面可见时发送心跳；隐藏/退出时停止或离开。 */
export function usePresenceHeartbeat() {
  const { user } = useAuth();
  const timerRef = useRef<number | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    const eligible = Boolean(user && !isStaff(user.role) && !user.is_debug);

    function stop() {
      if (timerRef.current != null) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    async function beat() {
      if (document.visibilityState === "hidden") return;
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        await sendHeartbeat();
      } catch {
        /* 心跳失败不打扰用户 */
      } finally {
        inFlight.current = false;
      }
    }

    if (!eligible) {
      stop();
      return;
    }

    void beat();
    timerRef.current = window.setInterval(() => {
      void beat();
    }, INTERVAL_MS);

    function onVisibility() {
      if (document.visibilityState === "visible") void beat();
    }
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      leavePresence().catch(() => undefined);
    };
  }, [user]);
}
