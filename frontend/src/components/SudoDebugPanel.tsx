import { useEffect, useRef, useState } from "react";
import { Bug, ChevronDown, MonitorPlay, RotateCcw } from "lucide-react";
import type { SudoViewAs } from "../lib/roles";

type Props = {
  viewAs: SudoViewAs;
  onViewChange: (v: SudoViewAs) => void;
  onResetProgress: () => void;
  resetBusy?: boolean;
  demoMode?: boolean;
  onTogglePreview?: () => void;
  onResetDemo?: () => void;
};

const VIEWS: { id: SudoViewAs; label: string }[] = [
  { id: "super_admin", label: "总管视角" },
  { id: "sub_admin", label: "子管视角" },
  { id: "participant", label: "参与者视角" },
];

/**
 * sudo / 开发调试入口：与正式业务按钮隔离，集中角色切换与重置操作。
 */
export function SudoDebugPanel({
  viewAs,
  onViewChange,
  onResetProgress,
  resetBusy = false,
  demoMode = false,
  onTogglePreview,
  onResetDemo,
}: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="sudo-debug" ref={rootRef}>
      <button
        type="button"
        className={`sudo-debug-trigger${open ? " open" : ""}`}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        title="调试工具（仅 sudo）"
      >
        <Bug size={14} strokeWidth={2} aria-hidden />
        调试工具
        <ChevronDown size={14} strokeWidth={2} aria-hidden />
      </button>
      {open ? (
        <div className="sudo-debug-menu" role="menu">
          <p className="sudo-debug-section">切换视角</p>
          <div className="sudo-debug-views" role="group" aria-label="调试视角">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                role="menuitemradio"
                aria-checked={viewAs === v.id}
                className={viewAs === v.id ? "active" : ""}
                onClick={() => {
                  onViewChange(v.id);
                  setOpen(false);
                }}
              >
                {v.label}
              </button>
            ))}
          </div>
          <p className="sudo-debug-section">预览与重置</p>
          {onTogglePreview ? (
            <button
              type="button"
              role="menuitem"
              className="sudo-debug-item"
              onClick={() => {
                onTogglePreview();
                setOpen(false);
              }}
            >
              <MonitorPlay size={14} strokeWidth={2} aria-hidden />
              {demoMode ? "返回管理后台" : "预览参与端"}
            </button>
          ) : null}
          {demoMode && onResetDemo ? (
            <button
              type="button"
              role="menuitem"
              className="sudo-debug-item"
              onClick={() => {
                onResetDemo();
                setOpen(false);
              }}
            >
              <RotateCcw size={14} strokeWidth={2} aria-hidden />
              重置演示数据
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="sudo-debug-item danger"
            disabled={resetBusy}
            onClick={() => {
              onResetProgress();
              setOpen(false);
            }}
          >
            <RotateCcw size={14} strokeWidth={2} aria-hidden />
            {resetBusy ? "重置中…" : "重置本人进度"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
