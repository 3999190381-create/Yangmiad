import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import {
  ArrowLeftRight,
  ClipboardList,
  Download,
  FileText,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  LayoutList,
  LogOut,
  Megaphone,
  MonitorPlay,
  RotateCcw,
  Trophy,
  User,
  UserCog,
  Users,
} from "lucide-react";
import { getPublicAppVersion } from "../api/admin";
import { useAuth } from "../context/AuthContext";
import { useTitleHandoff } from "../hooks/useTitleHandoff";
import { useSitePages } from "../hooks/useSite";
import { isStaff, isSubAdmin, isSuperAdmin, type SudoViewAs } from "../lib/roles";
import { AnnouncementBell } from "./AnnouncementBell";
import { NavScrollGlow } from "./NavScrollGlow";

type View =
  | "bfi"
  | "games"
  | "rank"
  | "notices"
  | "profile"
  | "ops"
  | "users"
  | "experiments"
  | "export"
  | "accounts"
  | "invites"
  | "sub_admins"
  | "audit"
  | "pages"
  | "content";

type NavItem = { id: View; icon: LucideIcon; label: string };
type NavGroup = { label: string; items: NavItem[] };

const userNavBase: NavItem[] = [
  { id: "bfi", icon: FileText, label: "BFI-44 问卷" },
  { id: "games", icon: FlaskConical, label: "博弈 PK" },
  { id: "rank", icon: Trophy, label: "排行榜" },
  { id: "profile", icon: User, label: "我的账号" },
];

const superAdminNavGroups: NavGroup[] = [
  {
    label: "实验运营",
    items: [
      { id: "ops", icon: LayoutDashboard, label: "运营总览" },
      { id: "users", icon: Users, label: "参与者数据" },
      { id: "experiments", icon: FlaskConical, label: "场景管理" },
      { id: "export", icon: Download, label: "导出" },
    ],
  },
  {
    label: "拉人与协作",
    items: [
      { id: "invites", icon: KeyRound, label: "邀请码" },
      { id: "sub_admins", icon: UserCog, label: "子管理员" },
    ],
  },
  {
    label: "站点配置",
    items: [
      { id: "pages", icon: LayoutList, label: "参与端页面" },
      { id: "content", icon: Megaphone, label: "文案与公告" },
    ],
  },
  {
    label: "系统",
    items: [{ id: "audit", icon: ClipboardList, label: "操作记录" }],
  },
  {
    label: "账号",
    items: [{ id: "profile", icon: User, label: "我的账号" }],
  },
];

const subAdminNavGroups: NavGroup[] = [
  {
    label: "我的团队",
    items: [
      { id: "ops", icon: LayoutDashboard, label: "团队概览" },
      { id: "users", icon: Users, label: "我的参与者" },
      { id: "invites", icon: KeyRound, label: "我的邀请码" },
    ],
  },
  {
    label: "账号",
    items: [{ id: "profile", icon: User, label: "我的账号" }],
  },
];

const fallbackTitles: Record<View, [string, string]> = {
  bfi: ["BFI-44 人格问卷", "完成当前问卷"],
  games: ["博弈 PK", "选择一个实验"],
  rank: ["排行榜", "查看实验排名"],
  notices: ["公告栏", "查看最新消息"],
  profile: ["我的账号", "管理账号信息"],
  ops: ["运营总览", "实时状态与运行态势"],
  users: ["参与者数据", "查看参与者记录"],
  experiments: ["场景管理", "管理实验场景"],
  export: ["数据导出", "导出实验数据"],
  accounts: ["邀请码", "管理邀请码"],
  invites: ["邀请码", "管理邀请码"],
  sub_admins: ["子管理员", "管理子管理员"],
  audit: ["操作记录", "查看后台操作"],
  pages: ["参与端页面", "管理页面显示"],
  content: ["文案与公告", "管理站点内容"],
};

function shortSubtitle(configured: string | undefined, fallback: string): string {
  const text = configured?.trim();
  return text && text.length <= 18 ? text : fallback;
}

type Props = {
  view: View;
  onNavigate: (v: View) => void;
  demoMode?: boolean;
  onToggleDemo?: () => void;
  onResetDemo?: () => void;
  /** sudo 专用：当前视角；有值才显示切换器 */
  sudoViewAs?: SudoViewAs;
  onSudoViewChange?: (v: SudoViewAs) => void;
  /** 仅 sudo：重置本人实验进度 */
  onSudoResetProgress?: () => void;
  sudoResetBusy?: boolean;
  /** 侧栏按此角色渲染（sudo 可切换） */
  effectiveRole?: string;
  children: ReactNode;
};

export type { View };

function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon className="nav-icon" size={18} strokeWidth={2} aria-hidden />;
}

export function AppShell({
  view,
  onNavigate,
  demoMode = false,
  onToggleDemo,
  onResetDemo,
  sudoViewAs,
  onSudoViewChange,
  onSudoResetProgress,
  sudoResetBusy = false,
  effectiveRole,
  children,
}: Props) {
  const { user, logout } = useAuth();
  const role = effectiveRole ?? user?.role;
  const superAdmin = isSuperAdmin(role);
  const subAdmin = isSubAdmin(role);
  const staff = isStaff(role);
  const showParticipantUi = !staff || demoMode;
  const { byKey, pages } = useSitePages();
  const [appVersion, setAppVersion] = useState("v0.4.1");
  const [sudoFlash, setSudoFlash] = useState(false);
  const sudoFlashReady = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getPublicAppVersion()
      .then((v) => {
        if (!cancelled) setAppVersion(v);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sudoViewAs) return;
    if (!sudoFlashReady.current) {
      sudoFlashReady.current = true;
      return;
    }
    setSudoFlash(true);
    const t = window.setTimeout(() => setSudoFlash(false), 480);
    return () => window.clearTimeout(t);
  }, [sudoViewAs]);

  const staffGroups = superAdmin ? superAdminNavGroups : subAdmin ? subAdminNavGroups : [];
  const participantItems = userNavBase.filter((item) => {
    if (item.id === "profile") return true;
    const cfg = byKey[item.id];
    if (!pages.length) return true;
    return cfg?.status === "published";
  });

  const pageCfg = byKey[view];
  const titles = fallbackTitles[view] ?? fallbackTitles.users;
  let [fallbackTitle, fallbackSub] = titles;
  if (view === "ops" && subAdmin && !demoMode) {
    fallbackTitle = "团队概览";
    fallbackSub = "查看团队状态";
  }
  if (view === "users" && subAdmin && !demoMode) {
    fallbackTitle = "我的参与者";
    fallbackSub = "查看团队参与者";
  }
  if (view === "invites" && subAdmin && !demoMode) {
    fallbackTitle = "我的邀请码";
    fallbackSub = "复制邀请码";
  }
  const title =
    showParticipantUi && pageCfg?.title
      ? pageCfg.title
      : staff && !demoMode
        ? fallbackTitle
        : pageCfg?.title || fallbackTitle;
  const sub = demoMode
    ? "演示模式 · 数据不写入正式实验"
    : shortSubtitle(pageCfg?.subtitle, fallbackSub);

  useEffect(() => {
    if (!showParticipantUi || !pages.length) return;
    const allowed = new Set(
      pages.filter((p) => p.status === "published").map((p) => p.page_key),
    );
    if (
      !allowed.has(view) &&
      (view === "bfi" || view === "games" || view === "rank" || view === "notices")
    ) {
      const first = userNavBase.find((n) => allowed.has(n.id));
      if (first) onNavigate(first.id);
    }
  }, [showParticipantUi, pages, view, onNavigate]);

  const spaceLabel = demoMode
    ? "演示模式"
    : sudoViewAs
      ? sudoViewAs === "super_admin"
        ? "调试 · 总管界面"
        : sudoViewAs === "sub_admin"
          ? "调试 · 子管界面"
          : "调试 · 参与者界面"
      : superAdmin
        ? "运营后台"
        : subAdmin
          ? "子管后台"
          : "参与者空间";

  /** 全站壳层：正文大标题滚动挪进顶栏 */
  const titleHandoff = true;
  const placeholderRef = useRef<HTMLHeadingElement | null>(null);
  const flyerRef = useRef<HTMLHeadingElement | null>(null);
  useTitleHandoff(titleHandoff, { placeholderRef, flyerRef }, `${view}:${title}`);

  return (
    <section
      id="app"
      className={`${showParticipantUi ? "participant-shell" : "staff-shell"}${demoMode ? " demo-mode" : ""}${titleHandoff ? " shell-title-handoff" : ""}${sudoFlash ? " sudo-view-flash" : ""}`}
    >
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      {titleHandoff
        ? createPortal(
            <h1 ref={flyerRef} className="shell-title-flyer" aria-hidden>
              {title}
            </h1>,
            document.body,
          )
        : null}
      <aside className="sidebar">
        <div className="brand">
          <i>YM</i>
          <strong>YangMind Lab</strong>
        </div>
        <div className="space" id="space-title">
          {spaceLabel}
        </div>
        <NavScrollGlow>
          {showParticipantUi ? (
            <>
              <small>实验参与</small>
              {participantItems.map((item) => (
                <button
                  key={item.id}
                  data-view={item.id}
                  className={view === item.id ? "active" : ""}
                  onClick={() => onNavigate(item.id)}
                >
                  <span className="nav-icon-wrap">
                    <NavIcon icon={item.icon} />
                  </span>
                  {item.label}
                </button>
              ))}
            </>
          ) : (
            staffGroups.map((group) => (
              <div className="nav-group" key={group.label}>
                <small className="nav-group-label">{group.label}</small>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    data-view={item.id}
                    className={view === item.id ? "active" : ""}
                    onClick={() => onNavigate(item.id)}
                  >
                    <span className="nav-icon-wrap">
                      <NavIcon icon={item.icon} />
                    </span>
                    {item.label}
                  </button>
                ))}
              </div>
            ))
          )}
          <button
            className="mobile-logout"
            type="button"
            onClick={logout}
            title="切换账号"
            aria-label="切换账号"
          >
            <span className="nav-icon-wrap">
              <LogOut className="nav-icon" size={18} strokeWidth={2} aria-hidden />
            </span>
            切换账号
          </button>
        </NavScrollGlow>
        {staff && onToggleDemo ? (
          <button
            className="switch preview-switch"
            type="button"
            onClick={onToggleDemo}
            title={demoMode ? "返回管理后台" : "进入演示模式"}
            aria-label={demoMode ? "返回管理后台" : "进入演示模式"}
          >
            {demoMode ? (
              <>
                <ArrowLeftRight size={16} strokeWidth={2} aria-hidden />
                返回管理后台
              </>
            ) : (
              <>
                <MonitorPlay size={16} strokeWidth={2} aria-hidden />
                演示模式
              </>
            )}
          </button>
        ) : null}
        <div className="profile">
          <div className="avatar" id="avatar">
            {(user?.nickname || "?").slice(0, 1)}
          </div>
          <div className="profile-meta">
            <div className="profile-name-row">
              <b id="profile-name">{user?.nickname}</b>
              <span className="profile-version" title="平台版本">
                {appVersion}
              </span>
            </div>
            <small id="profile-id">
              {staff ? user?.email : `ID · ${user?.public_id}`}
            </small>
          </div>
          <button onClick={logout} title="切换账号" aria-label="切换账号">
            <LogOut size={16} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </aside>
      <main className="main" id="main-content">
        <header className={`topbar${titleHandoff ? " topbar--handoff" : ""}`}>
          <div className="topbar-text">
            <div className="crumb">
              YANGMIND LAB <em>/</em>{" "}
              <span id="crumb-role">{spaceLabel}</span>
            </div>
            <div className="topbar-title-slot">
              <h1 id="page-title" data-title-handoff-target={titleHandoff ? "" : undefined}>
                {title}
              </h1>
              <p id="page-sub">{sub}</p>
            </div>
          </div>
          <div className="topbar-actions">
            {sudoViewAs && onSudoViewChange ? (
              <div
                className={`sudo-view-switch sudo-view-${sudoViewAs}`}
                role="group"
                aria-label="调试视角"
              >
                {(
                  [
                    ["super_admin", "总管"],
                    ["sub_admin", "子管"],
                    ["participant", "参与者"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={sudoViewAs === id ? "active" : ""}
                    onClick={() => onSudoViewChange(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ) : null}
            {onSudoResetProgress ? (
              <button
                className="sudo-reset-btn"
                type="button"
                disabled={sudoResetBusy}
                onClick={onSudoResetProgress}
                title="清空本人问卷与对局进度"
              >
                <RotateCcw size={14} strokeWidth={2} aria-hidden />
                {sudoResetBusy ? "重置中…" : "重置进度"}
              </button>
            ) : null}
            {!demoMode ? <AnnouncementBell /> : null}
            {demoMode ? (
              <div className="preview-status" role="status">
                <span>演示 · 数据不保存</span>
                {onResetDemo ? (
                  <button type="button" onClick={onResetDemo}>
                    重置演示
                  </button>
                ) : null}
                <button type="button" onClick={onToggleDemo}>
                  返回管理后台
                </button>
              </div>
            ) : null}
          </div>
        </header>
        <div className="content" id="content">
          {titleHandoff ? (
            <div className="shell-page-head">
              <h1 ref={placeholderRef} className="shell-page-title-slot" aria-hidden>
                {title}
              </h1>
            </div>
          ) : null}
          {children}
        </div>
      </main>
    </section>
  );
}
