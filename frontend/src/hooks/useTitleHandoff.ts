import { useLayoutEffect, type RefObject } from "react";

/** 理想交接行程（像素） */
const IDEAL_HANDOFF_PX = 140;
/**
 * 可滚距离低于此值时关闭交接：标题固定在正文，避免短页
 * 因占位高度变化导致 maxScroll 抖动、标题闪烁。
 */
const MIN_HANDOFF_SCROLL_PX = 100;

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function easeSmooth(t: number) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function maxScrollY(): number {
  const el = document.documentElement;
  const body = document.body;
  const scrolling = document.scrollingElement;
  const scrollHeight = Math.max(
    scrolling?.scrollHeight ?? 0,
    el.scrollHeight,
    body?.scrollHeight ?? 0,
  );
  return Math.max(0, scrollHeight - window.innerHeight);
}

function scrollTop(): number {
  return window.scrollY || document.scrollingElement?.scrollTop || document.documentElement.scrollTop || 0;
}

type HandoffRefs = {
  placeholderRef: RefObject<HTMLElement | null>;
  flyerRef: RefObject<HTMLElement | null>;
};

/**
 * 壳层大标题 → 顶栏。
 * - 默认 / 短页：标题停在正文，不交接
 * - 足够长才可滚时：用冻结的行程做插值，避免高度反馈闪烁
 */
export function useTitleHandoff(enabled: boolean, refs: HandoffRefs, layoutKey: string) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const app = document.getElementById("app");
    if (!app) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let settleRaf = 0;
    const flyerNode = refs.flyerRef.current;
    /** 冻结的交接行程；null 表示本页不做滚动交接 */
    let frozenRange: number | null = null;

    function setMode(active: boolean) {
      app!.dataset.titleHandoff = active ? "1" : "0";
    }

    function hideFlyer() {
      const flyer = refs.flyerRef.current;
      if (!flyer) return;
      flyer.style.removeProperty("font-size");
      flyer.style.removeProperty("transform");
      delete flyer.dataset.ready;
    }

    /** 在 p=0 布局下测量可滚距离，避免占位收起污染结果 */
    function remasureCapability() {
      app!.style.setProperty("--title-handoff", "0");
      app!.style.setProperty("--title-handoff-sub", "0");
      const maxY = maxScrollY();
      if (maxY < MIN_HANDOFF_SCROLL_PX) {
        frozenRange = null;
        setMode(false);
      } else {
        frozenRange = Math.min(IDEAL_HANDOFF_PX, maxY);
        setMode(true);
      }
    }

    function progressFromScroll(): number {
      if (frozenRange == null || frozenRange <= 0) return 0;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      return clamp01(y / frozenRange);
    }

    function apply() {
      raf = 0;
      const placeholder = refs.placeholderRef.current;
      const flyer = refs.flyerRef.current;
      const target = document.querySelector<HTMLElement>("[data-title-handoff-target]");
      if (!placeholder || !flyer || !target) return;

      // Short pages use the normal in-flow title. Never leave a fixed flyer visible.
      if (frozenRange == null) {
        hideFlyer();
        return;
      }

      const raw = progressFromScroll();
      const p = reduced ? (raw >= 0.5 ? 1 : 0) : easeSmooth(raw);

      app!.style.setProperty("--title-handoff", p.toFixed(4));
      const sub =
        frozenRange == null
          ? 0
          : reduced
            ? p
            : easeSmooth(clamp01((p - 0.45) / 0.55));
      app!.style.setProperty("--title-handoff-sub", sub.toFixed(4));

      const from = placeholder.getBoundingClientRect();
      const to = target.getBoundingClientRect();
      if (to.width < 2) {
        hideFlyer();
        return;
      }

      const left = from.left + (to.left - from.left) * p;
      const top = from.top + (to.top - from.top) * p;
      const fromSize = 24;
      const toSize = parseFloat(getComputedStyle(target).fontSize) || 22;
      const fontSize = fromSize + (toSize - fromSize) * p;

      flyer.style.fontSize = `${fontSize}px`;
      flyer.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      flyer.dataset.ready = "1";
    }

    function onScroll() {
      if (!raf) raf = requestAnimationFrame(apply);
    }

    function onWindowResize() {
      remasureCapability();
      onScroll();
    }

    window.scrollTo(0, 0);
    remasureCapability();
    apply();
    /* 等一帧布局稳定后再冻结一次（列表首屏等） */
    settleRaf = requestAnimationFrame(() => {
      remasureCapability();
      apply();
    });

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onWindowResize, { passive: true });
    const main = document.querySelector(".main");
    main?.addEventListener("scroll", onScroll, { passive: true });

    /* 仅在「尚未开启交接」且停在顶部时，因内容变高再评估一次（如列表加载） */
    const ro = new ResizeObserver(() => {
      if (frozenRange != null) return;
      if (scrollTop() > 4) return;
      remasureCapability();
      onScroll();
    });
    const content = document.getElementById("content");
    if (content) ro.observe(content);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (settleRaf) cancelAnimationFrame(settleRaf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onWindowResize);
      main?.removeEventListener("scroll", onScroll);
      ro.disconnect();
      app.style.removeProperty("--title-handoff");
      app.style.removeProperty("--title-handoff-sub");
      delete app.dataset.titleHandoff;
      if (flyerNode) {
        flyerNode.style.removeProperty("font-size");
        flyerNode.style.removeProperty("transform");
        delete flyerNode.dataset.ready;
      }
    };
  }, [enabled, layoutKey, refs.placeholderRef, refs.flyerRef]);
}
