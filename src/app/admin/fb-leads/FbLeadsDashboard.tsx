"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  ExternalLink,
  FolderCog,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  getBoardMeta,
  JOB_BOARDS,
  MAPPABLE_FIELDS,
  type ApprovalStatus,
  type FbGroupLeadRecord,
  type FbGroupRecord,
  type GroupAudience,
  type JobBoardId,
  type MemberType,
  type QuestionMappingRule,
} from "@/lib/fb-leads/types";

interface LeadsStats {
  total: number;
  jobSeekers: number;
  employers: number;
  newsletterEmails: number;
  employerEmails: number;
  approved: number;
  byBoard: Record<string, number>;
}

interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

type GroupWithCount = FbGroupRecord & { lead_count?: number };

const EMPTY_STATS: LeadsStats = {
  total: 0,
  jobSeekers: 0,
  employers: 0,
  newsletterEmails: 0,
  employerEmails: 0,
  approved: 0,
  byBoard: {},
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function memberTypeBadge(type: MemberType) {
  switch (type) {
    case "job_seeker":
      return { label: "Job Seeker", cls: "fbm-badge fbm-badge-seeker" };
    case "employer":
      return { label: "Employer", cls: "fbm-badge fbm-badge-employer" };
    case "both":
      return { label: "Both", cls: "fbm-badge fbm-badge-both" };
    case "other":
      return { label: "Other", cls: "fbm-badge fbm-badge-unknown" };
    default:
      return { label: "Unknown", cls: "fbm-badge fbm-badge-unknown" };
  }
}

function statusBadge(status: ApprovalStatus) {
  switch (status) {
    case "approved":
      return { label: "Approved", cls: "fbm-badge fbm-badge-approved" };
    case "declined":
      return { label: "Declined", cls: "fbm-badge fbm-badge-declined" };
    default:
      return { label: "Pending", cls: "fbm-badge fbm-badge-pending" };
  }
}

export default function FbLeadsDashboard() {
  const [authState, setAuthState] = useState<"checking" | "locked" | "unconfigured" | "ready">(
    "checking"
  );
  const [secretInput, setSecretInput] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<"leads" | "groups">("leads");

  // Leads state
  const [leads, setLeads] = useState<FbGroupLeadRecord[]>([]);
  const [stats, setStats] = useState<LeadsStats>(EMPTY_STATS);
  const [pagination, setPagination] = useState<Pagination>({
    page: 1,
    limit: 50,
    total: 0,
    totalPages: 1,
  });
  const [loadingLeads, setLoadingLeads] = useState(false);

  // Filters
  const [boardFilter, setBoardFilter] = useState<string>("all");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [emailFilter, setEmailFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [page, setPage] = useState(1);

  // Groups state
  const [groups, setGroups] = useState<GroupWithCount[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);

  // UI state
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [selectedLead, setSelectedLead] = useState<FbGroupLeadRecord | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<FbGroupLeadRecord>>({});
  const [savingLead, setSavingLead] = useState(false);

  // Add lead modal
  const [showAddLead, setShowAddLead] = useState(false);
  const [newLead, setNewLead] = useState({
    full_name: "",
    job_board: "np" as JobBoardId,
    fb_group_id: "",
    fb_group_name: "",
    member_type: "job_seeker" as MemberType,
    phone: "",
    location: "",
    newsletter_email: "",
    job_seeker_category: "",
    employer_category: "",
    employer_email: "",
    employer_company: "",
    notes: "",
  });

  // Group editor modal
  const [editingGroup, setEditingGroup] = useState<{
    id?: string;
    fb_group_id: string;
    group_name: string;
    group_url: string;
    job_board: JobBoardId;
    group_audience: GroupAudience;
    question_mappings: QuestionMappingRule[];
    notes: string;
    backfill_leads: boolean;
  } | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Check initial auth session
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/fb-leads/auth", { cache: "no-store" });
        const data = await res.json();
        if (res.ok && data.authenticated) {
          setAuthState("ready");
        } else if (data.configured === false) {
          setAuthState("unconfigured");
        } else {
          setAuthState("locked");
        }
      } catch {
        setAuthState("locked");
      }
    })();
  }, []);

  const fetchLeads = useCallback(async () => {
    setLoadingLeads(true);
    try {
      const params = new URLSearchParams({
        job_board: boardFilter,
        fb_group_id: groupFilter,
        member_type: roleFilter,
        approval_status: statusFilter,
        has_email: emailFilter,
        page: String(page),
        limit: "50",
      });
      if (debouncedSearch) params.set("q", debouncedSearch);

      const res = await fetch(`/api/fb-leads?${params.toString()}`, { cache: "no-store" });
      if (res.status === 401) {
        setAuthState("locked");
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: "error", text: data.error || "Failed to load leads." });
        return;
      }
      setLeads(data.leads ?? []);
      setStats(data.stats ?? EMPTY_STATS);
      setPagination(
        data.pagination ?? { page: 1, limit: 50, total: 0, totalPages: 1 }
      );
    } catch {
      setNotice({ kind: "error", text: "Network error while loading leads." });
    } finally {
      setLoadingLeads(false);
    }
  }, [boardFilter, groupFilter, roleFilter, statusFilter, emailFilter, page, debouncedSearch]);

  const fetchGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const res = await fetch("/api/fb-groups", { cache: "no-store" });
      if (res.status === 401) {
        setAuthState("locked");
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setGroups(data.groups ?? []);
      }
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  useEffect(() => {
    if (authState === "ready") {
      fetchLeads();
    }
  }, [authState, fetchLeads]);

  useEffect(() => {
    if (authState === "ready") {
      fetchGroups();
    }
  }, [authState, fetchGroups]);

  const filteredGroupOptions = useMemo(() => {
    if (boardFilter === "all") return groups;
    return groups.filter((g) => g.job_board === boardFilter);
  }, [groups, boardFilter]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setLoginBusy(true);
    try {
      const res = await fetch("/api/fb-leads/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: secretInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Authentication failed");
        return;
      }
      setSecretInput("");
      setAuthState("ready");
    } catch {
      setAuthError("Could not reach server.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/fb-leads/auth", { method: "DELETE" });
    setAuthState("locked");
  }

  function openLeadDrawer(lead: FbGroupLeadRecord) {
    setSelectedLead(lead);
    setEditDraft({
      job_board: lead.job_board,
      member_type: lead.member_type,
      fb_approval_status: lead.fb_approval_status,
      full_name: lead.full_name,
      phone: lead.phone ?? "",
      location: lead.location ?? "",
      newsletter_email: lead.newsletter_email ?? "",
      newsletter_opt_in: lead.newsletter_opt_in,
      job_seeker_category: lead.job_seeker_category ?? "",
      job_seeker_status: lead.job_seeker_status ?? "",
      job_seeker_experience: lead.job_seeker_experience ?? "",
      employer_category: lead.employer_category ?? "",
      employer_email: lead.employer_email ?? "",
      employer_company: lead.employer_company ?? "",
      employer_hiring_roles: lead.employer_hiring_roles ?? "",
      notes: lead.notes ?? "",
    });
  }

  async function handleSaveLead() {
    if (!selectedLead) return;
    setSavingLead(true);
    try {
      const res = await fetch(`/api/fb-leads/${selectedLead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editDraft),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: "error", text: data.error || "Failed to update lead." });
        return;
      }
      setSelectedLead(null);
      setNotice({ kind: "ok", text: `Updated ${data.lead.full_name}.` });
      fetchLeads();
    } finally {
      setSavingLead(false);
    }
  }

  async function handleDeleteLead(id: string) {
    if (!window.confirm("Delete this lead from the master table?")) return;
    const res = await fetch(`/api/fb-leads/${id}`, { method: "DELETE" });
    if (res.ok) {
      setSelectedLead(null);
      setNotice({ kind: "ok", text: "Lead deleted." });
      fetchLeads();
    }
  }

  async function handleAddManualLead(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/fb-leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...newLead,
        fb_group_id: newLead.fb_group_id || "manual-entry",
        newsletter_opt_in: Boolean(newLead.newsletter_email),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setNotice({ kind: "error", text: data.error || "Failed to add lead." });
      return;
    }
    setShowAddLead(false);
    setNewLead({
      full_name: "",
      job_board: "np",
      fb_group_id: "",
      fb_group_name: "",
      member_type: "job_seeker",
      phone: "",
      location: "",
      newsletter_email: "",
      job_seeker_category: "",
      employer_category: "",
      employer_email: "",
      employer_company: "",
      notes: "",
    });
    setNotice({ kind: "ok", text: `Saved ${data.lead.full_name} to master table.` });
    fetchLeads();
  }

  function handleExport(preset: "master" | "newsletter" | "employers") {
    setExportOpen(false);
    const params = new URLSearchParams({
      preset,
      job_board: boardFilter,
      fb_group_id: groupFilter,
      member_type: roleFilter,
      approval_status: statusFilter,
      has_email: emailFilter,
    });
    if (debouncedSearch) params.set("q", debouncedSearch);
    window.location.href = `/api/fb-leads/export?${params.toString()}`;
  }

  async function handleSaveGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGroup) return;
    setSavingGroup(true);
    try {
      const url = editingGroup.id ? `/api/fb-groups/${editingGroup.id}` : "/api/fb-groups";
      const method = editingGroup.id ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingGroup),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ kind: "error", text: data.error || "Failed to save group." });
        return;
      }
      setEditingGroup(null);
      setNotice({ kind: "ok", text: `Saved group "${data.group.group_name}".` });
      fetchGroups();
      if (editingGroup.backfill_leads) fetchLeads();
    } finally {
      setSavingGroup(false);
    }
  }

  async function handleDeleteGroup(group: GroupWithCount) {
    if (!window.confirm(`Remove group config for "${group.group_name}"? (Collected leads stay intact.)`)) {
      return;
    }
    const res = await fetch(`/api/fb-groups/${group.id}`, { method: "DELETE" });
    if (res.ok) {
      setNotice({ kind: "ok", text: `Removed group "${group.group_name}".` });
      fetchGroups();
    }
  }

  if (authState === "checking") {
    return (
      <div className="fbm fbm-login-wrap">
        <div className="fbm-muted">Checking session...</div>
      </div>
    );
  }

  if (authState === "unconfigured") {
    return (
      <div className="fbm fbm-login-wrap">
        <div className="fbm-login-card">
          <div className="fbm-brand-row">
            <span className="fbm-brand-dot" />
            <span className="fbm-brand-name">Akari Labs · FB Master Table</span>
          </div>
          <h1 className="fbm-login-title">Setup Required</h1>
          <p className="fbm-muted" style={{ marginBottom: 14 }}>
            Add <code>SUPABASE_SERVICE_ROLE_KEY</code> and <code>FB_LEADS_ADMIN_SECRET</code> to{" "}
            <code>.env.local</code> (and Vercel), then run the migration{" "}
            <code>supabase/migrations/002_create_fb_group_leads.sql</code> in Supabase.
          </p>
        </div>
      </div>
    );
  }

  if (authState === "locked") {
    return (
      <div className="fbm fbm-login-wrap">
        <form className="fbm-login-card" onSubmit={handleLogin}>
          <div className="fbm-brand-row">
            <span className="fbm-brand-dot" />
            <span className="fbm-brand-name">Akari Labs</span>
          </div>
          <h1 className="fbm-login-title">FB Group Leads Master Table</h1>
          <p className="fbm-muted" style={{ marginBottom: 20 }}>
            Enter your <code>FB_LEADS_ADMIN_SECRET</code> to view leads across all 7 job boards.
          </p>
          {authError && <div className="fbm-alert fbm-alert-error">{authError}</div>}
          <div className="fbm-field" style={{ marginBottom: 16 }}>
            <label className="fbm-label" htmlFor="fb-admin-secret">
              Admin Secret
            </label>
            <input
              id="fb-admin-secret"
              type="password"
              className="fbm-input"
              placeholder="Paste FB_LEADS_ADMIN_SECRET"
              value={secretInput}
              onChange={(e) => setSecretInput(e.target.value)}
              autoFocus
              required
            />
          </div>
          <button
            type="submit"
            className="fbm-btn fbm-btn-primary"
            style={{ width: "100%" }}
            disabled={loginBusy}
          >
            {loginBusy ? "Signing in..." : "Unlock Master Table"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="fbm">
      <div className="fbm-container">
        {/* Header */}
        <header className="fbm-header">
          <div className="fbm-header-left">
            <span className="fbm-brand-dot" />
            <div>
              <h1 className="fbm-header-title">FB Group Leads Master Table</h1>
              <p className="fbm-header-sub">
                Central collector across all 7 Akari Labs job boards
              </p>
            </div>
          </div>

          <div className="fbm-header-actions">
            <div className="fbm-tabs">
              <button
                type="button"
                className={`fbm-tab ${activeTab === "leads" ? "active" : ""}`}
                onClick={() => setActiveTab("leads")}
              >
                <Table2 size={15} /> Master Table ({stats.total})
              </button>
              <button
                type="button"
                className={`fbm-tab ${activeTab === "groups" ? "active" : ""}`}
                onClick={() => setActiveTab("groups")}
              >
                <FolderCog size={15} /> Groups & Mappings ({groups.length})
              </button>
            </div>

            {activeTab === "leads" ? (
              <>
                <div className="fbm-export-menu">
                  <button
                    type="button"
                    className="fbm-btn fbm-btn-gold"
                    onClick={() => setExportOpen((o) => !o)}
                  >
                    <Download size={15} /> Export CSV
                  </button>
                  {exportOpen && (
                    <div className="fbm-dropdown">
                      <button type="button" onClick={() => handleExport("master")}>
                        All Master Columns (CSV)
                      </button>
                      <button type="button" onClick={() => handleExport("newsletter")}>
                        Newsletter Opt-Ins Only
                      </button>
                      <button type="button" onClick={() => handleExport("employers")}>
                        Employer Leads Only
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="fbm-btn fbm-btn-primary"
                  onClick={() => setShowAddLead(true)}
                >
                  <Plus size={15} /> Add Lead
                </button>
              </>
            ) : (
              <button
                type="button"
                className="fbm-btn fbm-btn-primary"
                onClick={() =>
                  setEditingGroup({
                    fb_group_id: "",
                    group_name: "",
                    group_url: "",
                    job_board: "np",
                    group_audience: "mixed",
                    question_mappings: [],
                    notes: "",
                    backfill_leads: false,
                  })
                }
              >
                <Plus size={15} /> Register FB Group
              </button>
            )}

            <button
              type="button"
              className="fbm-btn"
              onClick={() => {
                fetchLeads();
                fetchGroups();
              }}
              title="Refresh"
            >
              <RefreshCw size={15} />
            </button>

            <button type="button" className="fbm-btn" onClick={handleLogout} title="Sign out">
              <LogOut size={15} />
            </button>
          </div>
        </header>

        {notice && (
          <div
            className={`fbm-alert ${
              notice.kind === "error" ? "fbm-alert-error" : "fbm-alert-ok"
            }`}
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              style={{ background: "none", border: 0, color: "inherit", cursor: "pointer" }}
            >
              <X size={15} />
            </button>
          </div>
        )}

        {activeTab === "leads" ? (
          <>
            {/* 7-Board Strip */}
            <div className="fbm-board-strip">
              <button
                type="button"
                className={`fbm-board-pill ${boardFilter === "all" ? "active" : ""}`}
                onClick={() => {
                  setBoardFilter("all");
                  setGroupFilter("all");
                  setPage(1);
                }}
              >
                <span>All 7 Boards</span>
                <span className="fbm-board-count">{stats.total}</span>
              </button>
              {JOB_BOARDS.map((board) => (
                <button
                  key={board.id}
                  type="button"
                  className={`fbm-board-pill ${boardFilter === board.id ? "active" : ""}`}
                  onClick={() => {
                    setBoardFilter(board.id);
                    setGroupFilter("all");
                    setPage(1);
                  }}
                >
                  <span className="fbm-board-dot" style={{ background: board.color }} />
                  <span>{board.shortLabel}</span>
                  <span className="fbm-board-count">{stats.byBoard[board.id] ?? 0}</span>
                </button>
              ))}
            </div>

            {/* KPIs */}
            <div className="fbm-kpi-grid">
              <div className="fbm-kpi-card">
                <div className="fbm-kpi-label">Total Master Leads</div>
                <div className="fbm-kpi-value">{stats.total.toLocaleString()}</div>
              </div>
              <div className="fbm-kpi-card">
                <div className="fbm-kpi-label">Job Seekers</div>
                <div className="fbm-kpi-value" style={{ color: "var(--mint)" }}>
                  {stats.jobSeekers.toLocaleString()}
                </div>
              </div>
              <div className="fbm-kpi-card">
                <div className="fbm-kpi-label">Employers / Recruiters</div>
                <div className="fbm-kpi-value" style={{ color: "var(--gold)" }}>
                  {stats.employers.toLocaleString()}
                </div>
              </div>
              <div className="fbm-kpi-card">
                <div className="fbm-kpi-label">Newsletter Emails</div>
                <div className="fbm-kpi-value">{stats.newsletterEmails.toLocaleString()}</div>
              </div>
              <div className="fbm-kpi-card">
                <div className="fbm-kpi-label">Employer Emails</div>
                <div className="fbm-kpi-value">{stats.employerEmails.toLocaleString()}</div>
              </div>
            </div>

            {/* Filters */}
            <div className="fbm-filters">
              <div className="fbm-search-wrap">
                <Search size={15} className="fbm-search-icon" />
                <input
                  className="fbm-input fbm-input-search"
                  placeholder="Search name, email, phone, company, category, location, or answer..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>

              <select
                className="fbm-select"
                value={groupFilter}
                onChange={(e) => {
                  setGroupFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Groups ({filteredGroupOptions.length})</option>
                {filteredGroupOptions.map((g) => (
                  <option key={g.id} value={g.fb_group_id}>
                    {g.group_name} ({g.lead_count ?? 0})
                  </option>
                ))}
              </select>

              <select
                className="fbm-select"
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Roles</option>
                <option value="job_seeker">Job Seeker</option>
                <option value="employer">Employer</option>
                <option value="both">Both</option>
                <option value="unknown">Unknown</option>
              </select>

              <select
                className="fbm-select"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All FB Statuses</option>
                <option value="approved">Approved</option>
                <option value="pending">Pending</option>
                <option value="declined">Declined</option>
              </select>

              <select
                className="fbm-select"
                value={emailFilter}
                onChange={(e) => {
                  setEmailFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Any Email State</option>
                <option value="newsletter">Has Newsletter Email</option>
                <option value="employer">Has Employer Email</option>
                <option value="any">Has Any Email</option>
              </select>

              {(boardFilter !== "all" ||
                groupFilter !== "all" ||
                roleFilter !== "all" ||
                statusFilter !== "all" ||
                emailFilter !== "all" ||
                searchInput) && (
                <button
                  type="button"
                  className="fbm-btn fbm-btn-sm"
                  onClick={() => {
                    setBoardFilter("all");
                    setGroupFilter("all");
                    setRoleFilter("all");
                    setStatusFilter("all");
                    setEmailFilter("all");
                    setSearchInput("");
                    setPage(1);
                  }}
                >
                  Reset
                </button>
              )}
            </div>

            {/* Master Table */}
            <div className="fbm-table-card">
              {loadingLeads && leads.length === 0 ? (
                <div className="fbm-empty">Loading leads...</div>
              ) : leads.length === 0 ? (
                <div className="fbm-empty">
                  <p style={{ margin: "0 0 8px", fontSize: 15, color: "var(--ink)" }}>
                    No leads match these filters yet.
                  </p>
                  <p style={{ margin: 0 }}>
                    Open any Facebook Group Member Requests page with the Akari Labs Chrome
                    extension installed and click <strong>Scan &amp; Sync Page</strong> or{" "}
                    <strong>Approve</strong>.
                  </p>
                </div>
              ) : (
                <>
                  <div className="fbm-table-scroll">
                    <table className="fbm-table">
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Board / Group</th>
                          <th>Role</th>
                          <th>Newsletter / Contact</th>
                          <th>Location</th>
                          <th>Job Seeker Category</th>
                          <th>Employer Details</th>
                          <th>FB Status</th>
                          <th>Captured</th>
                        </tr>
                      </thead>
                      <tbody>
                        {leads.map((lead) => {
                          const board = getBoardMeta(lead.job_board);
                          const role = memberTypeBadge(lead.member_type);
                          const st = statusBadge(lead.fb_approval_status);
                          return (
                            <tr key={lead.id} onClick={() => openLeadDrawer(lead)}>
                              <td>
                                <div className="fbm-cell-primary">
                                  <span>{lead.full_name}</span>
                                  {lead.fb_profile_url && (
                                    <a
                                      href={lead.fb_profile_url}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      title="Open Facebook profile"
                                    >
                                      <ExternalLink size={13} />
                                    </a>
                                  )}
                                </div>
                                {lead.fb_joined_text && (
                                  <div className="fbm-cell-sub">{lead.fb_joined_text}</div>
                                )}
                              </td>
                              <td>
                                <span className="fbm-badge" style={{ background: "rgba(255,255,255,0.07)", color: board.color }}>
                                  <span className="fbm-board-dot" style={{ background: board.color }} />
                                  {board.shortLabel}
                                </span>
                                <div className="fbm-cell-sub" title={lead.fb_group_name ?? lead.fb_group_id}>
                                  {lead.fb_group_name || lead.fb_group_id}
                                </div>
                              </td>
                              <td>
                                <span className={role.cls}>{role.label}</span>
                              </td>
                              <td>
                                <div>{lead.newsletter_email || <span className="fbm-muted">—</span>}</div>
                                {lead.phone && <div className="fbm-cell-sub">{lead.phone}</div>}
                              </td>
                              <td>{lead.location || <span className="fbm-muted">—</span>}</td>
                              <td>
                                <div>{lead.job_seeker_category || <span className="fbm-muted">—</span>}</div>
                                {lead.job_seeker_status && (
                                  <div className="fbm-cell-sub">{lead.job_seeker_status}</div>
                                )}
                              </td>
                              <td>
                                <div>{lead.employer_company || <span className="fbm-muted">—</span>}</div>
                                {(lead.employer_category || lead.employer_email) && (
                                  <div className="fbm-cell-sub">
                                    {[lead.employer_category, lead.employer_email]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </div>
                                )}
                              </td>
                              <td>
                                <span className={st.cls}>{st.label}</span>
                                <div className="fbm-cell-sub">{lead.capture_trigger}</div>
                              </td>
                              <td style={{ whiteSpace: "nowrap", color: "var(--ink-2)" }}>
                                {formatDate(lead.captured_at)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="fbm-pagination">
                    <div>
                      Showing {(pagination.page - 1) * pagination.limit + 1}–
                      {Math.min(pagination.page * pagination.limit, pagination.total)} of{" "}
                      {pagination.total.toLocaleString()} matching leads
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="fbm-btn fbm-btn-sm"
                        disabled={pagination.page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Prev
                      </button>
                      <span style={{ lineHeight: "30px" }}>
                        Page {pagination.page} / {pagination.totalPages}
                      </span>
                      <button
                        type="button"
                        className="fbm-btn fbm-btn-sm"
                        disabled={pagination.page >= pagination.totalPages}
                        onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          /* Groups & Question Mappings Tab */
          <div>
            {loadingGroups && groups.length === 0 ? (
              <div className="fbm-empty">Loading groups...</div>
            ) : groups.length === 0 ? (
              <div className="fbm-table-card fbm-empty">
                <p style={{ margin: "0 0 8px", fontSize: 15, color: "var(--ink)" }}>
                  No Facebook groups registered yet.
                </p>
                <p style={{ margin: 0 }}>
                  Groups are auto-registered the first time the Chrome extension scans them, or you
                  can register all your groups across the 7 boards right here.
                </p>
              </div>
            ) : (
              <div className="fbm-groups-grid">
                {groups.map((g) => {
                  const board = getBoardMeta(g.job_board);
                  return (
                    <div key={g.id} className="fbm-group-card">
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          gap: 10,
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 15 }}>{g.group_name}</div>
                          <div className="fbm-cell-sub" style={{ maxWidth: 260 }}>
                            ID: {g.fb_group_id}
                          </div>
                        </div>
                        <span
                          className="fbm-badge"
                          style={{ background: "rgba(255,255,255,0.08)", color: board.color }}
                        >
                          <span className="fbm-board-dot" style={{ background: board.color }} />
                          {board.label}
                        </span>
                      </div>

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, color: "var(--ink-2)" }}>
                        <span>Audience: <strong>{g.group_audience}</strong></span>
                        <span>·</span>
                        <span>Leads: <strong>{g.lead_count ?? 0}</strong></span>
                        <span>·</span>
                        <span>Mappings: <strong>{g.question_mappings?.length ?? 0}</strong></span>
                      </div>

                      {Array.isArray(g.question_mappings) && g.question_mappings.length > 0 && (
                        <div style={{ fontSize: 12, color: "var(--ink-3)" }}>
                          {g.question_mappings.map((m, idx) => (
                            <div key={idx}>
                              • {m.questionPattern || `Q${m.questionIndex}`} →{" "}
                              <strong style={{ color: "var(--ink-2)" }}>{m.targetField}</strong>
                            </div>
                          ))}
                        </div>
                      )}

                      <div style={{ display: "flex", gap: 8, marginTop: "auto", paddingTop: 6 }}>
                        <button
                          type="button"
                          className="fbm-btn fbm-btn-sm"
                          onClick={() =>
                            setEditingGroup({
                              id: g.id,
                              fb_group_id: g.fb_group_id,
                              group_name: g.group_name,
                              group_url: g.group_url ?? "",
                              job_board: g.job_board,
                              group_audience: g.group_audience,
                              question_mappings: Array.isArray(g.question_mappings)
                                ? g.question_mappings
                                : [],
                              notes: g.notes ?? "",
                              backfill_leads: false,
                            })
                          }
                        >
                          Edit &amp; Map Questions
                        </button>
                        {g.group_url && (
                          <a
                            href={`${g.group_url.replace(/\/$/, "")}/member-requests`}
                            target="_blank"
                            rel="noreferrer"
                            className="fbm-btn fbm-btn-sm"
                          >
                            Member Requests <ExternalLink size={12} />
                          </a>
                        )}
                        <button
                          type="button"
                          className="fbm-btn fbm-btn-sm fbm-btn-danger"
                          style={{ marginLeft: "auto" }}
                          onClick={() => handleDeleteGroup(g)}
                          title="Delete group config"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lead Inspector & Editor Drawer */}
      {selectedLead && (
        <div className="fbm-backdrop" onClick={() => setSelectedLead(null)}>
          <div className="fbm-drawer" onClick={(e) => e.stopPropagation()}>
            <div className="fbm-drawer-head">
              <div>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{selectedLead.full_name}</div>
                <div className="fbm-cell-sub" style={{ maxWidth: 420 }}>
                  {selectedLead.fb_group_name || selectedLead.fb_group_id} · Captured{" "}
                  {formatDate(selectedLead.captured_at)} ({selectedLead.capture_trigger})
                </div>
              </div>
              <button
                type="button"
                className="fbm-btn fbm-btn-sm"
                onClick={() => setSelectedLead(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="fbm-drawer-body">
              <div className="fbm-section-title">Raw Facebook Answers</div>
              {Array.isArray(selectedLead.raw_answers) && selectedLead.raw_answers.length > 0 ? (
                selectedLead.raw_answers.map((qa, idx) => (
                  <div key={idx} className="fbm-qa-box">
                    <div className="fbm-qa-q">
                      Q{qa.index || idx + 1}: {qa.question || "(Question text unavailable)"}
                    </div>
                    <div className="fbm-qa-a">{qa.answer || "—"}</div>
                  </div>
                ))
              ) : (
                <div className="fbm-qa-box fbm-muted">No membership question answers captured.</div>
              )}

              {selectedLead.fb_joined_text && (
                <div className="fbm-qa-box">
                  <div className="fbm-qa-q">Facebook Profile / Card Info</div>
                  <div className="fbm-qa-a">{selectedLead.fb_joined_text}</div>
                </div>
              )}

              <div className="fbm-section-title">Classification &amp; Contact</div>
              <div className="fbm-form-grid">
                <div className="fbm-field">
                  <label className="fbm-label">Job Board</label>
                  <select
                    className="fbm-select"
                    value={editDraft.job_board ?? "other"}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, job_board: e.target.value as JobBoardId }))
                    }
                  >
                    {JOB_BOARDS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="fbm-field">
                  <label className="fbm-label">Member Type</label>
                  <select
                    className="fbm-select"
                    value={editDraft.member_type ?? "unknown"}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, member_type: e.target.value as MemberType }))
                    }
                  >
                    <option value="job_seeker">Job Seeker</option>
                    <option value="employer">Employer</option>
                    <option value="both">Both</option>
                    <option value="other">Other</option>
                    <option value="unknown">Unknown</option>
                  </select>
                </div>

                <div className="fbm-field">
                  <label className="fbm-label">Full Name</label>
                  <input
                    className="fbm-input"
                    value={editDraft.full_name ?? ""}
                    onChange={(e) => setEditDraft((d) => ({ ...d, full_name: e.target.value }))}
                  />
                </div>

                <div className="fbm-field">
                  <label className="fbm-label">FB Approval Status</label>
                  <select
                    className="fbm-select"
                    value={editDraft.fb_approval_status ?? "pending"}
                    onChange={(e) =>
                      setEditDraft((d) => ({
                        ...d,
                        fb_approval_status: e.target.value as ApprovalStatus,
                      }))
                    }
                  >
                    <option value="pending">Pending</option>
                    <option value="approved">Approved</option>
                    <option value="declined">Declined</option>
                  </select>
                </div>

                <div className="fbm-field">
                  <label className="fbm-label">Newsletter Email</label>
                  <input
                    className="fbm-input"
                    value={editDraft.newsletter_email ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, newsletter_email: e.target.value }))
                    }
                  />
                </div>

                <div className="fbm-field">
                  <label className="fbm-label">Phone Number</label>
                  <input
                    className="fbm-input"
                    value={editDraft.phone ?? ""}
                    onChange={(e) => setEditDraft((d) => ({ ...d, phone: e.target.value }))}
                  />
                </div>

                <div className="fbm-field fbm-field-full">
                  <label className="fbm-label">Location</label>
                  <input
                    className="fbm-input"
                    value={editDraft.location ?? ""}
                    onChange={(e) => setEditDraft((d) => ({ ...d, location: e.target.value }))}
                  />
                </div>
              </div>

              <div className="fbm-section-title">Job Seeker Fields</div>
              <div className="fbm-form-grid">
                <div className="fbm-field">
                  <label className="fbm-label">Job Seeker Category</label>
                  <input
                    className="fbm-input"
                    value={editDraft.job_seeker_category ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, job_seeker_category: e.target.value }))
                    }
                  />
                </div>
                <div className="fbm-field">
                  <label className="fbm-label">Job Seeker Status</label>
                  <input
                    className="fbm-input"
                    value={editDraft.job_seeker_status ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, job_seeker_status: e.target.value }))
                    }
                  />
                </div>
                <div className="fbm-field fbm-field-full">
                  <label className="fbm-label">Experience / Licenses</label>
                  <input
                    className="fbm-input"
                    value={editDraft.job_seeker_experience ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, job_seeker_experience: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="fbm-section-title">Employer Fields</div>
              <div className="fbm-form-grid">
                <div className="fbm-field">
                  <label className="fbm-label">Employer Company</label>
                  <input
                    className="fbm-input"
                    value={editDraft.employer_company ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, employer_company: e.target.value }))
                    }
                  />
                </div>
                <div className="fbm-field">
                  <label className="fbm-label">Employer Category</label>
                  <input
                    className="fbm-input"
                    value={editDraft.employer_category ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, employer_category: e.target.value }))
                    }
                  />
                </div>
                <div className="fbm-field">
                  <label className="fbm-label">Employer Email</label>
                  <input
                    className="fbm-input"
                    value={editDraft.employer_email ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, employer_email: e.target.value }))
                    }
                  />
                </div>
                <div className="fbm-field">
                  <label className="fbm-label">Hiring Roles</label>
                  <input
                    className="fbm-input"
                    value={editDraft.employer_hiring_roles ?? ""}
                    onChange={(e) =>
                      setEditDraft((d) => ({ ...d, employer_hiring_roles: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="fbm-section-title">Notes</div>
              <textarea
                className="fbm-textarea"
                value={editDraft.notes ?? ""}
                onChange={(e) => setEditDraft((d) => ({ ...d, notes: e.target.value }))}
              />
            </div>

            <div className="fbm-drawer-foot">
              <button
                type="button"
                className="fbm-btn fbm-btn-danger"
                onClick={() => handleDeleteLead(selectedLead.id)}
              >
                <Trash2 size={14} /> Delete
              </button>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className="fbm-btn"
                  onClick={() => setSelectedLead(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="fbm-btn fbm-btn-primary"
                  disabled={savingLead}
                  onClick={handleSaveLead}
                >
                  {savingLead ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual Add Lead Modal */}
      {showAddLead && (
        <div className="fbm-modal-wrap" onClick={() => setShowAddLead(false)}>
          <form
            className="fbm-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleAddManualLead}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>Add Lead to Master Table</h2>
              <button
                type="button"
                className="fbm-btn fbm-btn-sm"
                onClick={() => setShowAddLead(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="fbm-form-grid">
              <div className="fbm-field">
                <label className="fbm-label">Full Name *</label>
                <input
                  className="fbm-input"
                  required
                  value={newLead.full_name}
                  onChange={(e) => setNewLead((s) => ({ ...s, full_name: e.target.value }))}
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Job Board</label>
                <select
                  className="fbm-select"
                  value={newLead.job_board}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, job_board: e.target.value as JobBoardId }))
                  }
                >
                  {JOB_BOARDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Member Type</label>
                <select
                  className="fbm-select"
                  value={newLead.member_type}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, member_type: e.target.value as MemberType }))
                  }
                >
                  <option value="job_seeker">Job Seeker</option>
                  <option value="employer">Employer</option>
                  <option value="both">Both</option>
                </select>
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Phone</label>
                <input
                  className="fbm-input"
                  value={newLead.phone}
                  onChange={(e) => setNewLead((s) => ({ ...s, phone: e.target.value }))}
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Location</label>
                <input
                  className="fbm-input"
                  value={newLead.location}
                  onChange={(e) => setNewLead((s) => ({ ...s, location: e.target.value }))}
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Newsletter Email</label>
                <input
                  className="fbm-input"
                  type="email"
                  value={newLead.newsletter_email}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, newsletter_email: e.target.value }))
                  }
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Job Seeker Category</label>
                <input
                  className="fbm-input"
                  value={newLead.job_seeker_category}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, job_seeker_category: e.target.value }))
                  }
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Employer Category</label>
                <input
                  className="fbm-input"
                  value={newLead.employer_category}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, employer_category: e.target.value }))
                  }
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Employer Company</label>
                <input
                  className="fbm-input"
                  value={newLead.employer_company}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, employer_company: e.target.value }))
                  }
                />
              </div>
              <div className="fbm-field">
                <label className="fbm-label">Employer Email</label>
                <input
                  className="fbm-input"
                  type="email"
                  value={newLead.employer_email}
                  onChange={(e) =>
                    setNewLead((s) => ({ ...s, employer_email: e.target.value }))
                  }
                />
              </div>
              <div className="fbm-field fbm-field-full">
                <label className="fbm-label">Notes</label>
                <textarea
                  className="fbm-textarea"
                  value={newLead.notes}
                  onChange={(e) => setNewLead((s) => ({ ...s, notes: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button type="button" className="fbm-btn" onClick={() => setShowAddLead(false)}>
                Cancel
              </button>
              <button type="submit" className="fbm-btn fbm-btn-primary">
                Save Lead
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group & Question Mappings Modal */}
      {editingGroup && (
        <div className="fbm-modal-wrap" onClick={() => setEditingGroup(null)}>
          <form
            className="fbm-modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveGroup}
          >
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>
                {editingGroup.id ? "Edit Facebook Group" : "Register Facebook Group"}
              </h2>
              <button
                type="button"
                className="fbm-btn fbm-btn-sm"
                onClick={() => setEditingGroup(null)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="fbm-form-grid">
              <div className="fbm-field fbm-field-full">
                <label className="fbm-label">Group Name *</label>
                <input
                  className="fbm-input"
                  required
                  placeholder="e.g. NP Jobs & Hiring Network"
                  value={editingGroup.group_name}
                  onChange={(e) =>
                    setEditingGroup((g) => (g ? { ...g, group_name: e.target.value } : null))
                  }
                />
              </div>

              <div className="fbm-field">
                <label className="fbm-label">FB Group URL</label>
                <input
                  className="fbm-input"
                  placeholder="https://www.facebook.com/groups/..."
                  value={editingGroup.group_url}
                  onChange={(e) => {
                    const url = e.target.value;
                    const match = url.match(/facebook\.com\/groups\/([^/?#]+)/i);
                    setEditingGroup((g) =>
                      g
                        ? {
                            ...g,
                            group_url: url,
                            fb_group_id:
                              !g.id && match?.[1] ? match[1] : g.fb_group_id,
                          }
                        : null
                    );
                  }}
                />
              </div>

              <div className="fbm-field">
                <label className="fbm-label">FB Group ID or Slug *</label>
                <input
                  className="fbm-input"
                  required
                  disabled={Boolean(editingGroup.id)}
                  placeholder="123456789012345 or group-slug"
                  value={editingGroup.fb_group_id}
                  onChange={(e) =>
                    setEditingGroup((g) => (g ? { ...g, fb_group_id: e.target.value } : null))
                  }
                />
              </div>

              <div className="fbm-field">
                <label className="fbm-label">Job Board</label>
                <select
                  className="fbm-select"
                  value={editingGroup.job_board}
                  onChange={(e) =>
                    setEditingGroup((g) =>
                      g ? { ...g, job_board: e.target.value as JobBoardId } : null
                    )
                  }
                >
                  {JOB_BOARDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label} ({b.domain})
                    </option>
                  ))}
                </select>
              </div>

              <div className="fbm-field">
                <label className="fbm-label">Group Audience</label>
                <select
                  className="fbm-select"
                  value={editingGroup.group_audience}
                  onChange={(e) =>
                    setEditingGroup((g) =>
                      g ? { ...g, group_audience: e.target.value as GroupAudience } : null
                    )
                  }
                >
                  <option value="mixed">Mixed (Job Seekers + Employers)</option>
                  <option value="job_seeker">Job Seekers Only</option>
                  <option value="employer">Employers / Recruiters Only</option>
                </select>
              </div>

              {editingGroup.id && (
                <div className="fbm-field fbm-field-full">
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={editingGroup.backfill_leads}
                      onChange={(e) =>
                        setEditingGroup((g) =>
                          g ? { ...g, backfill_leads: e.target.checked } : null
                        )
                      }
                    />
                    <span className="fbm-label">
                      Also update job_board on existing leads from this group
                    </span>
                  </label>
                </div>
              )}
            </div>

            <div className="fbm-section-title" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Question → Master Column Mappings</span>
              <button
                type="button"
                className="fbm-btn fbm-btn-sm"
                onClick={() =>
                  setEditingGroup((g) =>
                    g
                      ? {
                          ...g,
                          question_mappings: [
                            ...g.question_mappings,
                            { questionPattern: "", targetField: "newsletter_email" },
                          ],
                        }
                      : null
                  )
                }
              >
                <Plus size={13} /> Add Rule
              </button>
            </div>

            {editingGroup.question_mappings.length === 0 ? (
              <p className="fbm-muted" style={{ fontSize: 12.5, marginBottom: 12 }}>
                No custom rules — auto-detection will classify role, email, phone, location,
                specialty, and company automatically. Add rules if your group uses custom wording.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
                {editingGroup.question_mappings.map((rule, idx) => (
                  <div
                    key={idx}
                    style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8 }}
                  >
                    <input
                      className="fbm-input"
                      placeholder='Question text contains (e.g. "email")'
                      value={rule.questionPattern}
                      onChange={(e) => {
                        const next = [...editingGroup.question_mappings];
                        next[idx] = { ...next[idx], questionPattern: e.target.value };
                        setEditingGroup((g) => (g ? { ...g, question_mappings: next } : null));
                      }}
                    />
                    <select
                      className="fbm-select"
                      value={rule.targetField}
                      onChange={(e) => {
                        const next = [...editingGroup.question_mappings];
                        next[idx] = {
                          ...next[idx],
                          targetField: e.target.value as QuestionMappingRule["targetField"],
                        };
                        setEditingGroup((g) => (g ? { ...g, question_mappings: next } : null));
                      }}
                    >
                      {MAPPABLE_FIELDS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="fbm-btn fbm-btn-danger"
                      onClick={() => {
                        const next = editingGroup.question_mappings.filter((_, i) => i !== idx);
                        setEditingGroup((g) => (g ? { ...g, question_mappings: next } : null));
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button type="button" className="fbm-btn" onClick={() => setEditingGroup(null)}>
                Cancel
              </button>
              <button type="submit" className="fbm-btn fbm-btn-primary" disabled={savingGroup}>
                {savingGroup ? "Saving..." : "Save Group"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
