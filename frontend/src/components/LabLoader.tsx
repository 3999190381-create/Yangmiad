import { useState } from "react";

export type LabLoaderKind = "constellation" | "pulse" | "dilemma";

const KINDS: LabLoaderKind[] = ["constellation", "pulse", "dilemma"];

function pickKind(): LabLoaderKind {
  return KINDS[Math.floor(Math.random() * KINDS.length)]!;
}

function StarIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden>
      <path
        d="M8 0.6 9.35 6.65 15.4 8 9.35 9.35 8 15.4 6.65 9.35 0.6 8 6.65 6.65Z"
        fill="currentColor"
      />
    </svg>
  );
}

function Constellation() {
  return (
    <div className="lab-loader-stage lab-loader-constellation" aria-hidden>
      <i className="lab-dot" />
      <i className="lab-dot" />
      <i className="lab-dot" />
      <StarIcon className="lab-loader-star" />
    </div>
  );
}

function Pulse() {
  return (
    <div className="lab-loader-stage lab-loader-pulse" aria-hidden>
      <span className="lab-pulse-rail" />
      <span className="lab-pulse-spot" />
    </div>
  );
}

function Dilemma() {
  return (
    <div className="lab-loader-stage lab-loader-dilemma" aria-hidden>
      <span className="lab-dilemma-bar" />
      <span className="lab-dilemma-bar" />
    </div>
  );
}

type Props = {
  message?: string;
  /** 固定某一种；默认每次挂载随机 */
  kind?: LabLoaderKind;
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function LabLoader({ message, kind, size = "md", className = "" }: Props) {
  const [picked] = useState<LabLoaderKind>(() => kind ?? pickKind());

  return (
    <div
      className={`lab-loader lab-loader--${size}${className ? ` ${className}` : ""}`}
      role="status"
      aria-live="polite"
      data-kind={picked}
    >
      {picked === "constellation" ? <Constellation /> : null}
      {picked === "pulse" ? <Pulse /> : null}
      {picked === "dilemma" ? <Dilemma /> : null}
      {message ? <span className="lab-loader-msg">{message}</span> : null}
    </div>
  );
}
