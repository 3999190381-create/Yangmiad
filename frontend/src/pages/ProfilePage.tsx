import { useState, type FormEvent } from "react";
import { ApiError } from "../api/client";
import * as authApi from "../api/auth";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";

export function ProfilePage() {
  const { user, logout, refresh } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [birthDate, setBirthDate] = useState(user?.birth_date || "");
  const [gender, setGender] = useState(user?.gender || "");
  const [major, setMajor] = useState(user?.major || "");

  function switchAccount() {
    logout();
    toast("已退出当前账号，请登录其他账号");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast("新密码至少需要 6 个字符");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast("两次输入的新密码不一致");
      return;
    }
    setBusy(true);
    try {
      await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast("密码已更新，请使用新密码重新登录");
      logout();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "修改失败");
    } finally {
      setBusy(false);
    }
  }

  const passwordType = show ? "text" : "password";
  const reviewLabel = {
    incomplete: "待完善",
    pending: "待审核",
    approved: "已通过",
    rejected: "需修改",
  }[user?.profile_review_status || "incomplete"];

  async function onProfileSubmit(e: FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    try {
      await authApi.updateProfile({
        full_name: fullName.trim(),
        birth_date: birthDate,
        gender,
        major: major.trim(),
      });
      await refresh();
      toast("个人资料已提交，等待管理员审核");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "资料提交失败");
    } finally {
      setProfileBusy(false);
    }
  }

  return (
    <div className="page">
      <section className="hero card">
        <div>
          <div className="eyebrow">我的账号</div>
          <h2 className="shell-title-dup">我的账号</h2>
          <p>查看基本信息，并在需要时自行修改登录密码。</p>
        </div>
        <button className="secondary" type="button" onClick={switchAccount}>
          切换账号
        </button>
      </section>

      <section className="card" style={{ marginTop: 18, padding: 22 }}>
        <div className="tablehead" style={{ border: 0, padding: 0, marginBottom: 16 }}>
          <h3>账号信息</h3>
        </div>
        <div className="profile-info-grid">
          <div>
            <small>昵称</small>
            <b>{user?.nickname}</b>
          </div>
          <div>
            <small>ID</small>
            <b>{user?.public_id}</b>
          </div>
          <div>
            <small>邮箱</small>
            <b>{user?.email}</b>
          </div>
        </div>
      </section>

      <section className="card profile-review-card" style={{ marginTop: 18, padding: 22 }}>
        <div className="tablehead" style={{ border: 0, padding: 0, marginBottom: 16 }}>
          <div>
            <div className="eyebrow">研究资料</div>
            <h3>完善个人信息</h3>
          </div>
          <span className={`badge profile-${user?.profile_review_status || "incomplete"}`}>
            {reviewLabel}
          </span>
        </div>
        {user?.profile_review_status === "rejected" && user.profile_review_note ? (
          <div className="alert" role="alert">
            <i>!</i><div><b>资料需要修改</b><small>{user.profile_review_note}</small></div>
          </div>
        ) : null}
        <form className="cms-form profile-form" style={{ padding: 0 }} onSubmit={onProfileSubmit}>
          <label className="field">姓名
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" required minLength={2} />
          </label>
          <label className="field">出生日期
            <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} required />
            <small>{user?.age ? `系统计算年龄：${user.age} 岁` : "年龄将由出生日期自动计算，避免两者不一致"}</small>
          </label>
          <label className="field">性别
            <select value={gender} onChange={(e) => setGender(e.target.value)} required>
              <option value="">请选择</option><option value="female">女</option><option value="male">男</option>
              <option value="non_binary">非二元/其他</option><option value="prefer_not_to_say">不愿透露</option>
            </select>
          </label>
          <label className="field">专业
            <input value={major} onChange={(e) => setMajor(e.target.value)} placeholder="例如：经济学" required minLength={2} />
          </label>
          <div className="cms-form-actions">
            <button className="primary" type="submit" disabled={profileBusy}>
              {profileBusy ? "提交中…" : user?.profile_review_status === "approved" ? "更新并重新审核" : "提交审核"}
            </button>
          </div>
        </form>
      </section>

      <section className="card" style={{ marginTop: 18, padding: 22 }}>
        <div className="tablehead" style={{ border: 0, padding: 0, marginBottom: 16 }}>
          <h3>修改密码</h3>
          <button className="secondary" type="button" onClick={() => setShow((v) => !v)}>
            {show ? "隐藏" : "显示"}密码
          </button>
        </div>
        <form className="cms-form" style={{ padding: 0 }} onSubmit={onSubmit}>
          <label className="field">
            当前密码
            <input
              type={passwordType}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <label className="field">
            新密码
            <input
              type={passwordType}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={6}
            />
          </label>
          <label className="field">
            确认新密码
            <input
              type={passwordType}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              required
              minLength={6}
            />
          </label>
          <div className="cms-form-actions">
            <button className="primary" type="submit" disabled={busy}>
              {busy ? "保存中…" : "更新密码"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
