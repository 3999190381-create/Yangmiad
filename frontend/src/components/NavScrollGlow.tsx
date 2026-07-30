import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

const THUMB_RATIO = 0.3;
const THUMB_MIN = 64;
const THUMB_MAX = 104;
const HIDE_MS = 2400;

type Props = {
  children: ReactNode;
};

function FourPointStar() {
  return (
    <svg className="nav-scroll-glow-star" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M8 0.6 9.35 6.65 15.4 8 9.35 9.35 8 15.4 6.65 9.35 0.6 8 6.65 6.65Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function NavScrollGlow({ children }: Props) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const hideTimer = useRef(0);
  const dragRef = useRef<{ grabY: number; thumbH: number } | null>(null);
  const hoveringRef = useRef(false);

  const [visible, setVisible] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [needed, setNeeded] = useState(false);
  const [metrics, setMetrics] = useState({ top: 0, height: 72, progress: 0 });

  const sync = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const max = nav.scrollHeight - nav.clientHeight;
    const canScroll = max > 4;
    setNeeded(canScroll);
    if (!canScroll) {
      setVisible(false);
      return;
    }
    const thumbH = Math.min(
      THUMB_MAX,
      Math.max(THUMB_MIN, Math.round(nav.clientHeight * THUMB_RATIO)),
    );
    const travel = Math.max(0, nav.clientHeight - thumbH);
    const p = max > 0 ? nav.scrollTop / max : 0;
    setMetrics({ top: p * travel, height: thumbH, progress: p });
  }, []);

  const scheduleHide = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    if (dragRef.current || hoveringRef.current) return;
    hideTimer.current = window.setTimeout(() => {
      if (!dragRef.current && !hoveringRef.current) setVisible(false);
    }, HIDE_MS);
  }, []);

  const show = useCallback(() => {
    setVisible(true);
    window.clearTimeout(hideTimer.current);
  }, []);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const onScroll = () => {
      sync();
      show();
      scheduleHide();
    };
    const onResize = () => sync();

    sync();
    nav.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    const ro = new ResizeObserver(onResize);
    ro.observe(nav);
    const mo = new MutationObserver(onResize);
    mo.observe(nav, { childList: true, subtree: true });

    return () => {
      nav.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      ro.disconnect();
      mo.disconnect();
      window.clearTimeout(hideTimer.current);
    };
  }, [scheduleHide, show, sync]);

  /**
   * 侧栏任意位置滚轮都只作用在导航列表上，禁止链式滚动到右侧主内容。
   * （仅 overflow 容器触顶/触底、或滚在 brand/profile 上时，浏览器会把滚轮传给页面。）
   */
  useEffect(() => {
    const shell = shellRef.current;
    const nav = navRef.current;
    const sidebar = shell?.closest(".sidebar");
    if (!shell || !nav || !(sidebar instanceof HTMLElement)) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const max = Math.max(0, nav.scrollHeight - nav.clientHeight);
      if (max > 0) {
        nav.scrollTop = Math.min(max, Math.max(0, nav.scrollTop + e.deltaY));
        sync();
        show();
        scheduleHide();
      }
    };

    sidebar.addEventListener("wheel", onWheel, { passive: false });
    return () => sidebar.removeEventListener("wheel", onWheel);
  }, [scheduleHide, show, sync]);

  const scrollToClientY = useCallback(
    (clientY: number) => {
      const nav = navRef.current;
      const shell = shellRef.current;
      const drag = dragRef.current;
      if (!nav || !shell || !drag) return;
      const max = nav.scrollHeight - nav.clientHeight;
      if (max <= 0) return;
      const rect = shell.getBoundingClientRect();
      const travel = Math.max(0, nav.clientHeight - drag.thumbH);
      const y = clientY - rect.top - drag.grabY;
      const p = travel > 0 ? Math.min(1, Math.max(0, y / travel)) : 0;
      nav.scrollTop = p * max;
      sync();
    },
    [sync],
  );

  const onRailPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!needed || e.button !== 0) return;
    const nav = navRef.current;
    const shell = shellRef.current;
    if (!nav || !shell) return;

    const thumbH = metrics.height;
    const shellRect = shell.getBoundingClientRect();
    const localY = e.clientY - shellRect.top;
    const thumbTop = metrics.top;
    const onThumb = localY >= thumbTop && localY <= thumbTop + thumbH;

    let grabY: number;
    if (onThumb) {
      grabY = localY - thumbTop;
    } else {
      const travel = Math.max(0, nav.clientHeight - thumbH);
      const max = nav.scrollHeight - nav.clientHeight;
      const p = travel > 0 ? Math.min(1, Math.max(0, (localY - thumbH / 2) / travel)) : 0;
      nav.scrollTop = p * max;
      sync();
      grabY = thumbH / 2;
    }

    dragRef.current = { grabY, thumbH };
    setDragging(true);
    show();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    scrollToClientY(e.clientY);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    scrollToClientY(e.clientY);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    scheduleHide();
  };

  const onRailEnter = () => {
    hoveringRef.current = true;
    show();
  };

  const onRailLeave = () => {
    hoveringRef.current = false;
    if (!dragRef.current) scheduleHide();
  };

  const onRailKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const nav = navRef.current;
    if (!nav) return;
    const line = 44;
    const page = Math.max(80, nav.clientHeight * 0.8);
    let next: number | null = null;
    if (e.key === "ArrowDown") next = nav.scrollTop + line;
    else if (e.key === "ArrowUp") next = nav.scrollTop - line;
    else if (e.key === "PageDown") next = nav.scrollTop + page;
    else if (e.key === "PageUp") next = nav.scrollTop - page;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = nav.scrollHeight;
    if (next === null) return;
    e.preventDefault();
    nav.scrollTo({ top: next, behavior: "smooth" });
    show();
    scheduleHide();
  };

  return (
    <div className="nav-scroll-shell" ref={shellRef}>
      <nav className="nav" id="nav" ref={navRef}>
        {children}
      </nav>
      {needed ? (
        <div
          className={`nav-scroll-rail${visible || dragging ? " is-active" : ""}`}
          role="scrollbar"
          tabIndex={0}
          aria-label="侧栏导航滚动"
          aria-controls="nav"
          aria-orientation="vertical"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(metrics.progress * 100)}
          onPointerEnter={onRailEnter}
          onPointerLeave={onRailLeave}
          onPointerDown={onRailPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onFocus={show}
          onBlur={scheduleHide}
          onKeyDown={onRailKeyDown}
        >
          <div
            className={`nav-scroll-glow${visible || dragging ? " is-visible" : ""}${dragging ? " is-dragging" : ""}`}
            style={{ transform: `translateY(${metrics.top}px)`, height: metrics.height }}
            aria-hidden
            title="拖动滚动导航"
          >
            <span className="nav-scroll-glow-line" aria-hidden />
            <span className="nav-scroll-glow-spot" aria-hidden />
            <FourPointStar />
          </div>
        </div>
      ) : null}
    </div>
  );
}
