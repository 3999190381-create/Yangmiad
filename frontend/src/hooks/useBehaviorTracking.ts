import { useEffect, useRef } from "react";
import {
  sendBehaviorEvents,
  type BehaviorEvent,
  type BehaviorEventType,
  type BehaviorSurface,
} from "../api/analytics";

const STORAGE_KEY = "ym_behavior_event_queue";
const SESSION_KEY = "ym_behavior_session_id";
const DEVICE_KEY = "ym_behavior_device_id";
const MAX_OFFLINE_EVENTS = 300;
let pending: BehaviorEvent[] = [];
let loadedStoredEvents = false;
let flushTimer: number | null = null;
let flushing = false;
let queueOwner = "";

function ownerStorageKey() {
  return `${STORAGE_KEY}:${queueOwner}`;
}

function saveEventsForOwner(owner: string, events: BehaviorEvent[]) {
  try {
    const key = `${STORAGE_KEY}:${owner}`;
    const existing = JSON.parse(localStorage.getItem(key) || "[]");
    const combined = [...(Array.isArray(existing) ? existing : []), ...events];
    localStorage.setItem(key, JSON.stringify(combined.slice(-MAX_OFFLINE_EVENTS)));
  } catch {
    // 追踪失败不能影响实验主流程。
  }
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function storedId(storage: Storage, key: string) {
  try {
    let value = storage.getItem(key);
    if (!value) {
      value = newId();
      storage.setItem(key, value);
    }
    return value;
  } catch {
    return newId();
  }
}

function loadStoredEvents() {
  if (loadedStoredEvents) return;
  loadedStoredEvents = true;
  try {
    const parsed = JSON.parse(localStorage.getItem(ownerStorageKey()) || "[]");
    if (Array.isArray(parsed)) pending.push(...parsed.slice(-MAX_OFFLINE_EVENTS));
    localStorage.removeItem(ownerStorageKey());
  } catch {
    localStorage.removeItem(ownerStorageKey());
  }
}

function savePendingEvents() {
  try {
    if (pending.length) localStorage.setItem(ownerStorageKey(), JSON.stringify(pending.slice(-MAX_OFFLINE_EVENTS)));
    else localStorage.removeItem(ownerStorageKey());
  } catch {
    // 追踪失败不能影响实验主流程。
  }
}

function prepareOwner(owner: string) {
  if (queueOwner === owner) return;
  if (queueOwner) savePendingEvents();
  if (flushTimer !== null) window.clearTimeout(flushTimer);
  flushTimer = null;
  pending = [];
  loadedStoredEvents = false;
  queueOwner = owner;
  loadStoredEvents();
}

async function flushEvents(keepalive = false) {
  if (flushing || !pending.length) return;
  flushing = true;
  const ownerAtFlush = queueOwner;
  const batch = pending.splice(0, 50);
  try {
    await sendBehaviorEvents(batch, keepalive);
    if (queueOwner === ownerAtFlush) savePendingEvents();
  } catch {
    if (queueOwner === ownerAtFlush) {
      pending.unshift(...batch);
      savePendingEvents();
    } else {
      saveEventsForOwner(ownerAtFlush, batch);
    }
  } finally {
    flushing = false;
  }
}

function scheduleFlush() {
  if (flushTimer !== null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushEvents();
  }, 3000);
}

function safeElementKey(target: Element) {
  const marked = target.closest<HTMLElement>("[data-track]");
  if (marked?.dataset.track) return marked.dataset.track.slice(0, 96);
  const control = target.closest<HTMLElement>("button, input, select, textarea, a");
  if (!control) return null;
  const identity = control.id || control.getAttribute("name") || control.getAttribute("type") || "control";
  return `${control.tagName.toLowerCase()}:${identity}`.slice(0, 96);
}

type TrackProperties = Record<string, string | number | boolean | null>;

export function useBehaviorTracking({ surface, stage, participantKey, enabled = true }: {
  surface: BehaviorSurface;
  stage: string;
  participantKey: string;
  enabled?: boolean;
}) {
  const stageRef = useRef(stage);
  const mountedAt = useRef(Date.now());
  const maxScroll = useRef(0);

  useEffect(() => {
    stageRef.current = stage;
  }, [stage]);

  useEffect(() => {
    if (!enabled || !participantKey) return;
    prepareOwner(participantKey);
    const sessionId = storedId(sessionStorage, `${SESSION_KEY}:${participantKey}`);
    const deviceId = storedId(localStorage, DEVICE_KEY);
    const track = (eventType: BehaviorEventType, properties: TrackProperties = {}, elementKey?: string | null) => {
      pending.push({
        event_id: newId(), session_id: sessionId, device_id: deviceId, surface,
        event_type: eventType, stage: stageRef.current.slice(0, 64),
        element_key: elementKey || undefined, occurred_at: new Date().toISOString(), properties,
      });
      if (pending.length >= 20) void flushEvents();
      else scheduleFlush();
    };

    mountedAt.current = Date.now();
    track("page_view", {
      language: navigator.language,
      viewport_width: window.innerWidth,
      viewport_height: window.innerHeight,
    });

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(".page")) return;
      const key = safeElementKey(target);
      if (key) track("click", { tag: target.tagName.toLowerCase() }, key);
    };
    const onChange = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement)) return;
      if (!target.closest(".page")) return;
      const question = target.closest<HTMLElement>("[data-item-no]")?.dataset.itemNo;
      track("field_change", {
        control_type: target instanceof HTMLInputElement ? target.type : target.tagName.toLowerCase(),
        value_length: String(target.value || "").length,
        question_no: question ? Number(question) : null,
      }, safeElementKey(target));
    };
    let lastScrollAt = 0;
    const onScroll = () => {
      const now = Date.now();
      if (now - lastScrollAt < 500) return;
      lastScrollAt = now;
      const height = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
      const depth = Math.min(100, Math.round((window.scrollY / height) * 100));
      for (const milestone of [25, 50, 75, 100]) {
        if (depth >= milestone && maxScroll.current < milestone) {
          maxScroll.current = milestone;
          track("scroll_depth", { percent: milestone });
        }
      }
    };
    let resizeTimer: number | null = null;
    let lastViewport = `${window.innerWidth}x${window.innerHeight}`;
    let lastViewportAt = Date.now();
    const onResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        const width = window.innerWidth;
        const height = window.innerHeight;
        const viewport = `${width}x${height}`;
        if (viewport === lastViewport) return;
        const previousViewport = lastViewport;
        const previousDuration = Date.now() - lastViewportAt;
        lastViewport = viewport;
        lastViewportAt = Date.now();
        const screenWidth = Math.max(window.screen.width, 1);
        const screenHeight = Math.max(window.screen.height, 1);
        const widthRatio = Math.min(1, width / screenWidth);
        const heightRatio = Math.min(1, height / screenHeight);
        track("viewport_resize", {
          viewport_width: width,
          viewport_height: height,
          width_ratio_pct: Math.round(widthRatio * 100),
          height_ratio_pct: Math.round(heightRatio * 100),
          layout: width <= 560 ? "compact" : width <= 900 ? "narrow" : "wide",
          previous_viewport: previousViewport,
          previous_duration_ms: previousDuration,
        });
      }, 400);
    };
    const onVisibility = () => {
      const hidden = document.visibilityState === "hidden";
      track("visibility", { state: document.visibilityState });
      if (hidden) {
        track("page_exit", {
          duration_ms: Date.now() - mountedAt.current,
          reason: "hidden",
          viewport: lastViewport,
          viewport_duration_ms: Date.now() - lastViewportAt,
        });
        void flushEvents(true);
      }
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    void flushEvents();
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      track("page_exit", {
        duration_ms: Date.now() - mountedAt.current,
        reason: "navigate",
        viewport: lastViewport,
        viewport_duration_ms: Date.now() - lastViewportAt,
      });
      void flushEvents(true);
    };
  }, [enabled, participantKey, surface]);

  useEffect(() => {
    if (!enabled || !participantKey) return;
    prepareOwner(participantKey);
    pending.push({
      event_id: newId(),
      session_id: storedId(sessionStorage, `${SESSION_KEY}:${participantKey}`),
      device_id: storedId(localStorage, DEVICE_KEY),
      surface,
      event_type: "stage_view",
      stage: stage.slice(0, 64),
      occurred_at: new Date().toISOString(),
      properties: {},
    });
    scheduleFlush();
  }, [enabled, participantKey, stage, surface]);
}
