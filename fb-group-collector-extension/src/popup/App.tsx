import React, { useCallback, useEffect, useState } from "react";
import { saveSettings } from "../shared/storage";
import {
  DEFAULT_SETTINGS,
  getBoardMeta,
  JOB_BOARDS,
  type ExtensionSettings,
  type FbGroupConfig,
  type GroupAudience,
  type JobBoardId,
  type LeadPayload,
  type RuntimeMessage,
  type SyncStatusSummary,
} from "../shared/types";

interface ActivePageContext {
  onMemberRequestsPage: boolean;
  group: FbGroupConfig | null;
  visibleCount: number;
  detectedQuestions: string[];
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function downloadLocalCsv(leads: LeadPayload[]) {
  const headers = [
    "Job Board",
    "FB Group",
    "Full Name",
    "Member Type",
    "Phone",
    "Location",
    "Newsletter Email",
    "Job Seeker Category",
    "Employer Category",
    "Employer Email",
    "Employer Company",
    "FB Status",
    "Q1",
    "A1",
    "Q2",
    "A2",
    "Q3",
    "A3",
    "Captured At",
  ];
  const rows = leads.map((l) =>
    [
      l.job_board,
      l.fb_group_name,
      l.full_name,
      l.member_type,
      l.phone,
      l.location,
      l.newsletter_email,
      l.job_seeker_category,
      l.employer_category,
      l.employer_email,
      l.employer_company,
      l.fb_approval_status,
      l.question_1,
      l.answer_1,
      l.question_2,
      l.answer_2,
      l.question_3,
      l.answer_3,
      l.captured_at,
    ]
      .map(csvCell)
      .join(",")
  );
  const csv = "\uFEFF" + [headers.join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `akari-fb-leads-local-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [tab, setTab] = useState<"sync" | "groups" | "settings">("sync");
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<SyncStatusSummary>({
    pendingCount: 0,
    syncedTotal: 0,
    syncedToday: 0,
    lastSyncAt: null,
    lastError: null,
  });
  const [groups, setGroups] = useState<FbGroupConfig[]>([]);
  const [recent, setRecent] = useState<LeadPayload[]>([]);
  const [queue, setQueue] = useState<LeadPayload[]>([]);
  const [pageCtx, setPageCtx] = useState<ActivePageContext | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    const res = await chrome.runtime.sendMessage({ type: "GET_STATUS" } satisfies RuntimeMessage);
    if (res?.ok) {
      setSettings(res.settings);
      setStats(res.stats);
      setGroups(res.groups ?? []);
      setRecent(res.recent ?? []);
      setQueue(res.queue ?? []);
    }

    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab?.id && activeTab.url?.includes("facebook.com")) {
      try {
        const ctx = await chrome.tabs.sendMessage(activeTab.id, {
          type: "GET_PAGE_CONTEXT",
        } satisfies RuntimeMessage);
        if (ctx) setPageCtx(ctx);
      } catch {
        setPageCtx(null);
      }
    } else {
      setPageCtx(null);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function handleScanActiveTab() {
    setBusy(true);
    setNotice(null);
    try {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) {
        setNotice({ ok: false, text: "No active Facebook tab found." });
        return;
      }
      const res = await chrome.tabs.sendMessage(activeTab.id, {
        type: "TRIGGER_PAGE_SCAN",
      } satisfies RuntimeMessage);
      setNotice({ ok: Boolean(res?.ok), text: res?.message || "Scan completed." });
      await loadStatus();
    } catch {
      setNotice({
        ok: false,
        text: "Open a Facebook Group Member Requests page and reload if needed.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleFlushQueue() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await chrome.runtime.sendMessage({ type: "FLUSH_QUEUE" } satisfies RuntimeMessage);
      if (res?.ok) {
        setNotice({
          ok: true,
          text: `Flushed queue: ${res.inserted} new, ${res.updated} updated.`,
        });
      } else {
        setNotice({ ok: false, text: res?.error || "Sync failed." });
      }
      await loadStatus();
    } finally {
      setBusy(false);
    }
  }

  async function handleSyncGroups() {
    setBusy(true);
    setNotice(null);
    try {
      const res = await chrome.runtime.sendMessage({ type: "SYNC_GROUPS" } satisfies RuntimeMessage);
      if (res?.ok) {
        setNotice({ ok: true, text: `Synced ${res.groups?.length ?? 0} groups from backend.` });
      } else {
        setNotice({ ok: false, text: res?.error || "Could not sync groups." });
      }
      await loadStatus();
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateGroup(group: FbGroupConfig) {
    const res = await chrome.runtime.sendMessage({
      type: "SAVE_GROUP_CONFIG",
      group,
    } satisfies RuntimeMessage);
    setNotice({
      ok: Boolean(res?.ok),
      text: res?.ok
        ? `Updated ${group.group_name} → ${group.job_board.toUpperCase()}`
        : res?.error || "Saved locally",
    });
    await loadStatus();
  }

  async function handleSaveAndTestSettings(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const saved = await saveSettings(settings);
      setSettings(saved);
      const res = await chrome.runtime.sendMessage({
        type: "TEST_CONNECTION",
        apiBaseUrl: saved.apiBaseUrl,
        apiSecret: saved.apiSecret,
      } satisfies RuntimeMessage);
      if (res?.ok) {
        await chrome.runtime.sendMessage({ type: "SYNC_GROUPS" } satisfies RuntimeMessage);
        setNotice({ ok: true, text: "Connected to Akari Labs Master Table & synced groups!" });
      } else {
        setNotice({ ok: false, text: res?.error || "Connection test failed." });
      }
      await loadStatus();
    } finally {
      setBusy(false);
    }
  }

  async function toggleSetting(key: keyof ExtensionSettings, value: boolean) {
    const updated = await saveSettings({ [key]: value });
    setSettings(updated);
  }

  function openMasterTable() {
    const base = (settings.apiBaseUrl || "https://akarilabs.net").replace(/\/+$/, "");
    chrome.tabs.create({ url: `${base}/admin/fb-leads` });
  }

  const allLocalLeads = [...queue, ...recent];

  return (
    <div>
      <header className="pop-head">
        <div className="pop-brand">
          <span className="pop-dot" />
          <div>
            <div className="pop-title">Akari FB Group Collector</div>
            <div className="pop-sub">Master Table Sync · All 7 Job Boards</div>
          </div>
        </div>
        <button
          type="button"
          className="pop-btn pop-btn-gold"
          style={{ flex: "none", height: 28, fontSize: 11 }}
          onClick={openMasterTable}
        >
          Master Table
        </button>
      </header>

      <nav className="pop-tabs">
        <button
          type="button"
          className={`pop-tab ${tab === "sync" ? "active" : ""}`}
          onClick={() => setTab("sync")}
        >
          Collect &amp; Sync
        </button>
        <button
          type="button"
          className={`pop-tab ${tab === "groups" ? "active" : ""}`}
          onClick={() => setTab("groups")}
        >
          Groups ({groups.length})
        </button>
        <button
          type="button"
          className={`pop-tab ${tab === "settings" ? "active" : ""}`}
          onClick={() => setTab("settings")}
        >
          Settings
        </button>
      </nav>

      <main className="pop-body">
        {!settings.apiSecret && tab !== "settings" && (
          <div className="pop-notice pop-notice-err">
            Add your <strong>FB_LEADS_ADMIN_SECRET</strong> in the <strong>Settings</strong> tab to
            sync collected answers to the Master Table.
          </div>
        )}

        {notice && (
          <div className={`pop-notice ${notice.ok ? "pop-notice-ok" : "pop-notice-err"}`}>
            {notice.text}
          </div>
        )}

        {tab === "sync" && (
          <>
            <div className="pop-stats">
              <div className="pop-stat">
                <div className="pop-stat-val" style={{ color: "#4be6b4" }}>
                  {stats.syncedToday}
                </div>
                <div className="pop-stat-lbl">Synced Today</div>
              </div>
              <div className="pop-stat">
                <div className="pop-stat-val">{stats.syncedTotal}</div>
                <div className="pop-stat-lbl">Total Synced</div>
              </div>
              <div className="pop-stat">
                <div
                  className="pop-stat-val"
                  style={{ color: stats.pendingCount > 0 ? "#f59e0b" : "#83947f" }}
                >
                  {stats.pendingCount}
                </div>
                <div className="pop-stat-lbl">Offline Queue</div>
              </div>
            </div>

            <div className="pop-card">
              {pageCtx?.onMemberRequestsPage && pageCtx.group ? (
                <>
                  <div style={{ fontWeight: 600 }}>{pageCtx.group.group_name}</div>
                  <div className="pop-sub">
                    Board: <strong>{getBoardMeta(pageCtx.group.job_board).label}</strong> ·{" "}
                    {pageCtx.visibleCount} pending requests on screen
                  </div>
                  <button
                    type="button"
                    className="pop-btn pop-btn-primary"
                    disabled={busy}
                    onClick={handleScanActiveTab}
                  >
                    {busy ? "Scanning..." : "Scan & Sync Visible Requests"}
                  </button>
                </>
              ) : (
                <div className="pop-sub">
                  Navigate to any Facebook Group → <strong>Member requests</strong> page to capture
                  answers automatically on Approve or via manual Scan.
                </div>
              )}

              <div className="pop-row">
                {stats.pendingCount > 0 && (
                  <button
                    type="button"
                    className="pop-btn pop-btn-gold"
                    disabled={busy}
                    onClick={handleFlushQueue}
                  >
                    Retry Queue ({stats.pendingCount})
                  </button>
                )}
                {allLocalLeads.length > 0 && (
                  <button
                    type="button"
                    className="pop-btn"
                    onClick={() => downloadLocalCsv(allLocalLeads)}
                  >
                    Export Local CSV ({allLocalLeads.length})
                  </button>
                )}
              </div>

              {stats.lastError && (
                <div className="pop-sub" style={{ color: "#fda4af" }}>
                  Last error: {stats.lastError}
                </div>
              )}
            </div>

            <div>
              <div className="pop-label">Recent Captured Leads ({recent.length})</div>
              {recent.length === 0 ? (
                <div className="pop-card pop-sub">No leads captured yet in this browser.</div>
              ) : (
                <div className="pop-lead-list">
                  {recent.slice(0, 20).map((lead) => {
                    const board = getBoardMeta(lead.job_board);
                    return (
                      <div key={lead.dedupe_key} className="pop-lead-item">
                        <div className="pop-lead-top">
                          <span>{lead.full_name}</span>
                          <span className="pop-badge" style={{ color: board.color }}>
                            {board.shortLabel} · {lead.member_type.replace("_", " ")}
                          </span>
                        </div>
                        <div className="pop-lead-sub">
                          {[
                            lead.newsletter_email || lead.employer_email,
                            lead.employer_company || lead.job_seeker_category,
                            lead.location,
                          ]
                            .filter(Boolean)
                            .join(" · ") || lead.fb_group_name}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {tab === "groups" && (
          <>
            <div className="pop-row">
              <button
                type="button"
                className="pop-btn pop-btn-primary"
                disabled={busy}
                onClick={handleSyncGroups}
              >
                {busy ? "Syncing..." : "Sync Groups from Server"}
              </button>
              <button type="button" className="pop-btn" onClick={openMasterTable}>
                Edit Mappings
              </button>
            </div>

            {groups.length === 0 ? (
              <div className="pop-card pop-sub">
                No groups registered yet. Visit a Facebook Group Member Requests page or register
                your groups in the Master Table admin UI.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 360, overflowY: "auto" }}>
                {groups.map((g) => (
                  <div key={g.fb_group_id} className="pop-group-item">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>{g.group_name}</strong>
                      <span className="pop-sub">{g.question_mappings?.length ?? 0} rules</span>
                    </div>
                    <div className="pop-row">
                      <select
                        className="pop-select"
                        value={g.job_board}
                        onChange={(e) =>
                          void handleUpdateGroup({
                            ...g,
                            job_board: e.target.value as JobBoardId,
                          })
                        }
                      >
                        {JOB_BOARDS.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                      <select
                        className="pop-select"
                        style={{ maxWidth: 122 }}
                        value={g.group_audience}
                        onChange={(e) =>
                          void handleUpdateGroup({
                            ...g,
                            group_audience: e.target.value as GroupAudience,
                          })
                        }
                      >
                        <option value="mixed">Mixed</option>
                        <option value="job_seeker">Job Seekers</option>
                        <option value="employer">Employers</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === "settings" && (
          <form className="pop-card" onSubmit={handleSaveAndTestSettings}>
            <div>
              <label className="pop-label" htmlFor="api-url">
                Akari Labs Backend URL
              </label>
              <input
                id="api-url"
                className="pop-input"
                placeholder="https://akarilabs.net"
                value={settings.apiBaseUrl}
                onChange={(e) => setSettings((s) => ({ ...s, apiBaseUrl: e.target.value }))}
              />
            </div>

            <div>
              <label className="pop-label" htmlFor="api-secret">
                Admin API Secret (FB_LEADS_ADMIN_SECRET)
              </label>
              <input
                id="api-secret"
                type="password"
                className="pop-input"
                placeholder="Paste your FB_LEADS_ADMIN_SECRET"
                value={settings.apiSecret}
                onChange={(e) => setSettings((s) => ({ ...s, apiSecret: e.target.value }))}
              />
            </div>

            <button type="submit" className="pop-btn pop-btn-primary" disabled={busy}>
              {busy ? "Testing..." : "Save & Test Connection"}
            </button>

            <div style={{ borderTop: "1px solid rgba(212,236,200,0.12)", paddingTop: 8 }}>
              <label className="pop-toggle">
                <span>Auto-capture on Approve click</span>
                <input
                  type="checkbox"
                  checked={settings.autoCaptureOnApprove}
                  onChange={(e) => void toggleSetting("autoCaptureOnApprove", e.target.checked)}
                />
              </label>
              <label className="pop-toggle">
                <span>Auto-capture on Approve All click</span>
                <input
                  type="checkbox"
                  checked={settings.autoCaptureOnApproveAll}
                  onChange={(e) => void toggleSetting("autoCaptureOnApproveAll", e.target.checked)}
                />
              </label>
              <label className="pop-toggle">
                <span>Capture on Decline click</span>
                <input
                  type="checkbox"
                  checked={settings.captureOnDecline}
                  onChange={(e) => void toggleSetting("captureOnDecline", e.target.checked)}
                />
              </label>
              <label className="pop-toggle">
                <span>Show floating collector bar on FB</span>
                <input
                  type="checkbox"
                  checked={settings.showFloatingBar}
                  onChange={(e) => void toggleSetting("showFloatingBar", e.target.checked)}
                />
              </label>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
