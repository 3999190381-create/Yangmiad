import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type ToastContextValue = {
  toast: (msg: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const timerRef = useRef<number | null>(null);

  const toast = useCallback((m: string) => {
    setMsg(m);
    setTick((n) => n + 1);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setMsg(null), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        key={tick}
        className={`toast${msg ? " show" : ""}`}
        id="toast"
        role="status"
        aria-live="polite"
      >
        <svg className="toast-star" viewBox="0 0 16 16" aria-hidden>
          <path
            d="M8 0.6 9.35 6.65 15.4 8 9.35 9.35 8 15.4 6.65 9.35 0.6 8 6.65 6.65Z"
            fill="currentColor"
          />
        </svg>
        <span>{msg}</span>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
