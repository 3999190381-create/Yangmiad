import { api } from "./client";

export type BehaviorSurface = "bfi" | "games";
export type BehaviorEventType =
  | "page_view"
  | "page_exit"
  | "stage_view"
  | "visibility"
  | "click"
  | "field_change"
  | "scroll_depth"
  | "viewport_resize";

export type BehaviorEvent = {
  event_id: string;
  session_id: string;
  device_id: string;
  surface: BehaviorSurface;
  event_type: BehaviorEventType;
  stage?: string;
  element_key?: string;
  occurred_at: string;
  properties: Record<string, string | number | boolean | null>;
};

export function sendBehaviorEvents(events: BehaviorEvent[], keepalive = false) {
  return api<{ accepted: number; duplicates: number }>("/api/v1/analytics/events", {
    method: "POST",
    json: { events },
    keepalive,
  });
}
