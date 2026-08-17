import { api, API_BASE } from "./client";

export type LeaderboardEntry = {
  rank: number;
  nickname: string;
  public_id: string;
  sessions_count: number;
  personality_summary: string;
  total_score: number;
};

export function getLeaderboard(period: "all" | "weekly" = "weekly") {
  return api<{ period: string; unlocked: boolean; items: LeaderboardEntry[] }>(
    `/api/v1/leaderboard?period=${period}`,
  );
}

export type AdminStats = {
  total_users: number;
  survey_completion_rate: number;
  valid_rounds: number;
  avg_coop_rate: number;
};

export type AdminUser = {
  id: number;
  nickname: string;
  public_id: string;
  email: string;
  role: string;
  total_score: number;
  sessions_count: number;
  personality_summary: string;
  survey_status: string;
  quality_passed: boolean | null;
  has_personality: boolean;
  status: string;
  can_retake_survey: boolean;
  retake_count: number;
  retake_block_reason: string | null;
  has_submitted_survey: boolean;
  quality_review_status: string | null;
  quality_soft_flags: string[];
  quality_hard_exclusion: boolean;
  is_debug?: boolean;
  full_name: string | null;
  birth_date: string | null;
  age: number | null;
  gender: string | null;
  major: string | null;
  class_name: string | null;
  student_id: string | null;
  profile_review_status: string;
  profile_review_note: string | null;
  current_manager_id: number | null;
  current_manager_public_id: string | null;
  current_manager_nickname: string | null;
  manager_history: Array<{
    manager_id?: number;
    manager_public_id?: string;
    manager_nickname?: string;
    transferred_at?: string;
  }>;
  created_at: string | null;
  survey_started_at: string | null;
  survey_submitted_at: string | null;
};

export type SurveyQualityReview = {
  user_id: number;
  response_id: number;
  quality_passed: boolean | null;
  quality_flags: Record<string, unknown> | null;
  attention_answers: Record<string, number>;
  diligence_answers: Record<string, number>;
  page_timings_seconds: Record<string, number>;
  blur_count: number;
  hard_exclusion: boolean;
  hard_exclusion_reasons: string[];
  soft_flags: string[];
  review_status: string;
  review_reason: string | null;
  started_at: string | null;
  submitted_at: string | null;
  duration_seconds: number | null;
  click_count: number;
  audit_events: Array<Record<string, string | number>>;
  answers: Array<{ item_no: number; stem: string; value: number; answered_at: string | null }>;
};

export type AdminPersonality = {
  user_id: number;
  nickname: string;
  public_id: string;
  summary_label: string;
  scores: Record<string, number>;
  dimensions: {
    code: string;
    name: string;
    english: string;
    score: number;
    general: string;
    band_text: string;
  }[];
  quality_passed?: boolean | null;
};

export type AdminScene = {
  id: number;
  scene_key: string;
  no: string;
  title: string;
  short_desc: string;
  option_a: string;
  option_b: string;
  option_a_text: string;
  option_b_text: string;
  required: boolean;
  enabled: boolean;
  sort_order: number;
  image_url: string | null;
  draft_content: Partial<AdminScene> | null;
};

export type AdminExperiment = {
  id: number;
  code: string;
  title: string;
  status: string;
  sort_order: number;
  rounds_per_scene: number;
  scenes: AdminScene[];
};

export type InviteCode = {
  id: number;
  code: string;
  kind: string;
  max_uses: number;
  used_count: number;
  enabled: boolean;
  note: string;
  owner_id?: number | null;
  owner_nickname?: string | null;
  is_debug?: boolean;
  created_at?: string;
};

export type SubAdmin = {
  id: number;
  nickname: string;
  email: string;
  public_id: string;
  status: "active" | "disabled" | string;
  invite_code?: string | null;
  invite_code_id?: number | null;
  owned_invite_count?: number;
  is_debug?: boolean;
  created_at?: string | null;
};

export type AccountEvent = {
  id: number;
  event_type: string;
  title?: string;
  detail: string;
  user_id: number | null;
  actor_id: number | null;
  created_at?: string;
};

export function getAdminStats() {
  return api<AdminStats>("/api/v1/admin/stats/overview");
}

export type OpsTrendPoint = {
  ts: string;
  online: number;
  playing: number;
  queue: number;
};

export type OpsFunnelStep = {
  key: string;
  label: string;
  count: number;
  rate: number;
  drop_from_prev?: number | null;
  highlight_drop?: boolean;
};

export type OpsSceneRow = {
  scene_id: number;
  scene_key: string;
  title: string;
  no: string;
  open: boolean;
  required: boolean;
  participants: number;
  completion_rate: number;
  avg_wait_seconds: number | null;
  timeout_rate: number | null;
  health: "good" | "warn" | "bad";
  health_reason: string;
};

export type OpsAlertEvent = {
  id: string;
  key: string;
  severity: "warning" | "critical";
  title: string;
  detail: string;
  action_label: string;
  action_view: string;
  first_seen_at: string;
  last_seen_at: string;
};

export type OpsOverview = {
  scope: "platform" | "team";
  updated_at: string;
  sampled_at: string;
  status: {
    level: "ok" | "attention" | "critical";
    label: string;
    headline: string;
    summary: string;
    online: number;
    queue: number;
    playing_people: number;
  };
  kpi: {
    online: number;
    online_delta: number | null;
    queue: number;
    queue_delta: number | null;
    playing_matches: number;
    playing_people: number;
    playing_delta: number | null;
    today_new: number;
    today_completed: number;
  };
  trend: OpsTrendPoint[];
  funnel: OpsFunnelStep[];
  scenes: OpsSceneRow[];
  events: OpsAlertEvent[];
  alerts: string[];
};

export function getOpsOverview() {
  return api<OpsOverview>("/api/v1/admin/stats/ops-overview");
}

export type TeamTrendDay = {
  date: string;
  label: string;
  recruited: number;
  completed: number;
};

export type TeamInviteProgress = {
  id: number;
  code: string;
  note: string;
  enabled: boolean;
  used_count: number;
  max_uses: number;
  unlimited: boolean;
  remaining: number | null;
  progress_pct: number | null;
};

export type TeamStage = {
  key: string;
  label: string;
  count: number;
};

export type TeamIncompleteRow = {
  user_id: number;
  nickname: string;
  public_id: string;
  stage_key: string;
  progress: string;
  last_active_at: string | null;
  last_active_label: string;
  online: boolean;
};

export type TeamOverview = {
  scope: "team";
  updated_at: string;
  kpi: {
    participants: number;
    online: number;
    survey_done: number;
    experiment_done: number;
  };
  trend_7d: TeamTrendDay[];
  invites: TeamInviteProgress[];
  stages: TeamStage[];
  incomplete: TeamIncompleteRow[];
  incomplete_total: number;
};

export function getTeamOverview() {
  return api<TeamOverview>("/api/v1/admin/stats/team-overview");
}

export function getAdminUsers(q?: string, page = 1, pageSize = 10) {
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (q) params.set("q", q);
  return api<{ total: number; items: AdminUser[]; page: number; page_size: number; pages: number }>(
    `/api/v1/admin/users?${params.toString()}`,
  );
}

export function getAdminPersonality(userId: number) {
  return api<AdminPersonality>(`/api/v1/admin/users/${userId}/personality`);
}

export function setUserStatus(userId: number, status: "active" | "disabled", transferToId?: number) {
  return api<{ ok: boolean }>(`/api/v1/admin/users/${userId}/status`, {
    method: "PATCH",
    json: { status, transfer_to_id: transferToId ?? null },
  });
}

export function reviewUserProfile(userId: number, status: "approved" | "rejected", note: string) {
  return api<{ ok: boolean; status: string }>(`/api/v1/admin/users/${userId}/profile-review`, {
    method: "PATCH",
    json: { status, note },
  });
}

export function updateUserProfile(
  userId: number,
  body: {
    full_name: string;
    birth_date: string;
    gender: string;
    major: string;
    class_name: string;
    student_id: string;
  },
) {
  return api<AdminUser>(`/api/v1/admin/users/${userId}/profile`, {
    method: "PATCH",
    json: body,
  });
}

export function resetUserPassword(userId: number, new_password: string) {
  return api<{ ok: boolean }>(`/api/v1/admin/users/${userId}/reset-password`, {
    method: "POST",
    json: { new_password },
  });
}

export function allowSurveyRetake(userId: number) {
  return api<{ ok: boolean; retake_count: number }>(
    `/api/v1/admin/users/${userId}/allow-survey-retake`,
    { method: "POST" },
  );
}

export function getSurveyQualityReview(userId: number) {
  return api<SurveyQualityReview>(`/api/v1/admin/users/${userId}/survey-quality`);
}

export function reviewSurveyQuality(
  userId: number,
  status: "kept" | "excluded",
  reason: string,
) {
  return api<SurveyQualityReview>(`/api/v1/admin/users/${userId}/survey-quality-review`, {
    method: "PATCH",
    json: { status, reason },
  });
}

export function getAdminExperiments() {
  return api<AdminExperiment[]>("/api/v1/admin/experiments");
}

export function patchExperiment(
  id: number,
  body: { title?: string; status?: string; rounds_per_scene?: number },
) {
  return api<AdminExperiment>(`/api/v1/admin/experiments/${id}`, {
    method: "PATCH",
    json: body,
  });
}

export function moveExperiment(id: number, direction: 1 | -1) {
  return api<{ ok: boolean }>(`/api/v1/admin/experiments/${id}/move?direction=${direction}`, {
    method: "POST",
  });
}

export function patchScene(
  id: number,
  body: {
    enabled?: boolean;
    required?: boolean;
    title?: string;
    short_desc?: string;
    option_a?: string;
    option_b?: string;
    option_a_text?: string;
    option_b_text?: string;
    image_url?: string;
    save_as_draft?: boolean;
  },
) {
  return api<AdminScene>(`/api/v1/admin/scenes/${id}`, {
    method: "PATCH",
    json: body,
  });
}

export type AdminPage = {
  id: number;
  page_key: string;
  title: string;
  subtitle: string;
  status: string;
  audience: string;
  sort_order: number;
  updated_at?: string;
};

export type AdminContentBlock = {
  id: number;
  block_key: string;
  title: string;
  body: string;
  locale: string;
  version: number;
  updated_at?: string;
};

export function getAdminPages() {
  return api<AdminPage[]>("/api/v1/admin/pages");
}

export function patchAdminPage(
  id: number,
  body: { title?: string; subtitle?: string; status?: string; sort_order?: number },
) {
  return api<AdminPage>(`/api/v1/admin/pages/${id}`, { method: "PATCH", json: body });
}

export function getAdminContentBlocks() {
  return api<AdminContentBlock[]>("/api/v1/admin/content-blocks");
}

export function patchAdminContentBlock(id: number, body: { title?: string; body?: string }) {
  return api<AdminContentBlock>(`/api/v1/admin/content-blocks/${id}`, {
    method: "PATCH",
    json: body,
  });
}

export type AnnouncementKind = "notice" | "changelog";
export type AnnouncementStatus = "published" | "draft";

export type SiteAnnouncement = {
  id: number;
  kind: AnnouncementKind | string;
  title: string;
  body: string;
  pinned: boolean;
  published_at: string | null;
  updated_at: string | null;
};

export type AdminAnnouncement = SiteAnnouncement & {
  status: AnnouncementStatus | string;
  created_at: string | null;
};

export function getSiteAnnouncements(kind?: AnnouncementKind) {
  const q = kind ? `?kind=${kind}` : "";
  return api<SiteAnnouncement[]>(`/api/v1/site/announcements${q}`);
}

export function getAdminAnnouncements() {
  return api<AdminAnnouncement[]>("/api/v1/admin/announcements");
}

export function createAdminAnnouncement(body: {
  kind: AnnouncementKind;
  title: string;
  body?: string;
  status?: AnnouncementStatus;
  pinned?: boolean;
}) {
  return api<AdminAnnouncement>("/api/v1/admin/announcements", {
    method: "POST",
    json: body,
  });
}

export function patchAdminAnnouncement(
  id: number,
  body: {
    kind?: AnnouncementKind;
    title?: string;
    body?: string;
    status?: AnnouncementStatus;
    pinned?: boolean;
  },
) {
  return api<AdminAnnouncement>(`/api/v1/admin/announcements/${id}`, {
    method: "PATCH",
    json: body,
  });
}

export function deleteAdminAnnouncement(id: number) {
  return api<{ ok: boolean }>(`/api/v1/admin/announcements/${id}`, { method: "DELETE" });
}

export type SitePage = {
  page_key: string;
  title: string;
  subtitle: string;
  status: string;
  sort_order: number;
};

export type SiteContent = {
  block_key: string;
  title: string;
  body: string;
  version: number;
};

export function getSitePages() {
  return api<SitePage[]>("/api/v1/site/pages");
}

export function getSiteContent() {
  return api<SiteContent[]>("/api/v1/site/content");
}

/** 登录页等：无需登录 */
export async function getPublicAppVersion(): Promise<string> {
  const res = await fetch(`${API_BASE}/api/v1/site/app-version`);
  if (!res.ok) return "v0.4.1";
  try {
    const data = (await res.json()) as { version?: string };
    return data.version?.trim() || "v0.4.1";
  } catch {
    return "v0.4.1";
  }
}

export function getAdminAppVersion() {
  return api<{ version: string }>("/api/v1/admin/app-version");
}

export function patchAdminAppVersion(version: string) {
  return api<{ version: string }>("/api/v1/admin/app-version", {
    method: "PATCH",
    json: { version },
  });
}

export function getInviteCodes() {
  return api<InviteCode[]>("/api/v1/admin/invite-codes");
}

export function getSubAdmins() {
  return api<SubAdmin[]>("/api/v1/admin/sub-admins");
}

export function createInviteCode(body: {
  code: string;
  kind: "sub_admin" | "participant";
  max_uses: number;
  note: string;
  owner_id?: number | null;
}) {
  return api<InviteCode>("/api/v1/admin/invite-codes", { method: "POST", json: body });
}

export function assignInviteCode(id: number, owner_id: number | null) {
  return api<InviteCode>(`/api/v1/admin/invite-codes/${id}/assign`, {
    method: "PATCH",
    json: { owner_id },
  });
}

export function toggleInviteCode(id: number, enabled: boolean) {
  return api<{ ok: boolean }>(`/api/v1/admin/invite-codes/${id}?enabled=${enabled}`, {
    method: "PATCH",
  });
}

export function getAccountEvents() {
  return api<AccountEvent[]>("/api/v1/admin/account-events");
}

export type ExportKind = "users" | "survey-answers" | "survey-quality" | "runs";
export type ExportFormat = "csv" | "json";

export async function downloadAdminExport(
  kind: ExportKind,
  format: ExportFormat = "csv",
  filename?: string,
): Promise<void> {
  const token = localStorage.getItem("ym_token");
  const params = new URLSearchParams({ format });
  if (filename?.trim()) params.set("filename", filename.trim());
  const res = await fetch(`${API_BASE}/api/v1/admin/export/${kind}?${params}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const data = await res.json();
      detail = data.detail || detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const disposition = res.headers.get("Content-Disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/);
  a.href = url;
  a.download = match?.[1] || `${filename || kind}.${format}`;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** @deprecated 请改用 downloadAdminExport */
export async function downloadAdminCsv(
  kind: "users" | "surveys" | "rounds",
): Promise<void> {
  const map: Record<string, ExportKind> = {
    users: "users",
    surveys: "survey-answers",
    rounds: "runs",
  };
  await downloadAdminExport(map[kind], "csv");
}
