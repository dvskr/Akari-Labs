import {
  JOB_BOARDS,
  MAPPABLE_FIELDS,
  type FbGroupConfig,
  type GroupAudience,
  type JobBoardId,
  type MappableFieldId,
  type QuestionMappingRule,
} from "../shared/types";

export interface FloatingBarCallbacks {
  onScanNow: () => Promise<void>;
  onToggleAutoScroll: () => void;
  onSaveGroupConfig: (cfg: FbGroupConfig) => Promise<void>;
  onOpenDashboard: () => void;
}

export interface FloatingBarState {
  groupId: string;
  groupName: string;
  groupUrl: string;
  jobBoard: JobBoardId;
  groupAudience: GroupAudience;
  questionMappings: QuestionMappingRule[];
  detectedQuestions: string[];
  visibleRequestCount: number;
  syncedSessionCount: number;
  pendingQueueCount: number;
  autoCaptureEnabled: boolean;
  isScrolling: boolean;
  isBusy: boolean;
}

const HOST_ID = "akari-fb-collector-host";

const SHADOW_CSS = `
:host {
  all: initial;
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 2147483640;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  color: #eef1e6;
}
* { box-sizing: border-box; }
.wrap {
  width: 348px;
  background: #0b1812;
  border: 1px solid rgba(75, 230, 180, 0.35);
  border-radius: 14px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.58);
  overflow: hidden;
  font-size: 13px;
  line-height: 1.4;
}
.wrap.minimized {
  width: auto;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  background: #10241b;
  border-bottom: 1px solid rgba(212, 236, 200, 0.14);
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: #4be6b4;
  box-shadow: 0 0 10px rgba(75, 230, 180, 0.7);
  flex-shrink: 0;
}
.title {
  font-weight: 700;
  font-size: 12.5px;
  color: #eef1e6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.icon-btn {
  background: rgba(255, 255, 255, 0.06);
  color: #cad3c0;
  border: 1px solid rgba(212, 236, 200, 0.16);
  border-radius: 6px;
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
  cursor: pointer;
}
.icon-btn:hover { background: rgba(255, 255, 255, 0.14); color: #fff; }
.body {
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.group-name {
  font-size: 12px;
  color: #9eaa95;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.select {
  flex: 1;
  background: #06100c;
  color: #eef1e6;
  border: 1px solid rgba(212, 236, 200, 0.22);
  border-radius: 8px;
  height: 30px;
  padding: 0 8px;
  font-size: 12px;
  outline: none;
}
.select:focus { border-color: #4be6b4; }
.stats {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #06100c;
  border: 1px solid rgba(212, 236, 200, 0.12);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 11.5px;
  color: #bcc7b3;
}
.stats strong { color: #eef1e6; }
.mint { color: #4be6b4; font-weight: 600; }
.gold { color: #ebc77f; font-weight: 600; }
.btn {
  flex: 1;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(212, 236, 200, 0.22);
  background: #142c21;
  color: #eef1e6;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 10px;
}
.btn:hover { background: #1a392b; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn-primary {
  background: #4be6b4;
  color: #06130d;
  border-color: transparent;
}
.btn-primary:hover { background: #6df0c5; }
.btn-stop {
  background: rgba(251, 113, 133, 0.2);
  color: #fda4af;
  border-color: rgba(251, 113, 133, 0.4);
}
.mapper {
  background: #06100c;
  border: 1px solid rgba(235, 199, 127, 0.28);
  border-radius: 9px;
  padding: 9px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 220px;
  overflow-y: auto;
}
.mapper-q {
  font-size: 11px;
  color: #cad3c0;
  margin-bottom: 3px;
}
.toast {
  padding: 7px 10px;
  border-radius: 8px;
  font-size: 11.5px;
  background: rgba(75, 230, 180, 0.15);
  border: 1px solid rgba(75, 230, 180, 0.35);
  color: #ccf7e6;
}
.toast.err {
  background: rgba(251, 113, 133, 0.16);
  border-color: rgba(251, 113, 133, 0.38);
  color: #fecdd3;
}
.foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11px;
  color: #83947f;
}
.link-btn {
  background: none;
  border: 0;
  color: #ebc77f;
  font-size: 11px;
  cursor: pointer;
  padding: 0;
  text-decoration: underline;
}
`;

export class FloatingCollectorBar {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private rootEl: HTMLDivElement | null = null;
  private state: FloatingBarState;
  private callbacks: FloatingBarCallbacks;
  private minimized = false;
  private mapperOpen = false;
  private toast: { text: string; isError: boolean } | null = null;
  private toastTimer: number | null = null;

  constructor(initialState: FloatingBarState, callbacks: FloatingBarCallbacks) {
    this.state = initialState;
    this.callbacks = callbacks;
  }

  mount(): void {
    if (document.getElementById(HOST_ID)) {
      this.host = document.getElementById(HOST_ID) as HTMLDivElement;
      this.shadow = this.host.shadowRoot;
      this.rootEl = this.shadow?.querySelector(".root-mount") as HTMLDivElement | null;
      this.render();
      return;
    }

    this.host = document.createElement("div");
    this.host.id = HOST_ID;
    this.shadow = this.host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = SHADOW_CSS;
    this.shadow.appendChild(style);

    this.rootEl = document.createElement("div");
    this.rootEl.className = "root-mount";
    this.shadow.appendChild(this.rootEl);

    document.documentElement.appendChild(this.host);
    this.render();
  }

  unmount(): void {
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.host?.remove();
    this.host = null;
    this.shadow = null;
    this.rootEl = null;
  }

  update(patch: Partial<FloatingBarState>): void {
    this.state = { ...this.state, ...patch };
    this.render();
  }

  showToast(text: string, isError = false): void {
    this.toast = { text, isError };
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast = null;
      this.render();
    }, 4500);
    this.render();
  }

  private render(): void {
    if (!this.rootEl) return;
    const s = this.state;

    if (this.minimized) {
      this.rootEl.innerHTML = `
        <div class="wrap minimized">
          <div class="head" style="border-bottom:0">
            <div class="brand">
              <span class="dot"></span>
              <span class="title">Akari Collector (${s.visibleRequestCount})</span>
            </div>
            <button class="icon-btn" data-action="expand">Open</button>
          </div>
        </div>
      `;
      this.rootEl
        .querySelector('[data-action="expand"]')
        ?.addEventListener("click", () => {
          this.minimized = false;
          this.render();
        });
      return;
    }

    const boardOptions = JOB_BOARDS.map(
      (b) =>
        `<option value="${b.id}" ${s.jobBoard === b.id ? "selected" : ""}>${b.label}</option>`
    ).join("");

    const audienceOptions = (
      [
        ["mixed", "Mixed"],
        ["job_seeker", "Job Seekers"],
        ["employer", "Employers"],
      ] as const
    )
      .map(
        ([val, lbl]) =>
          `<option value="${val}" ${s.groupAudience === val ? "selected" : ""}>${lbl}</option>`
      )
      .join("");

    let mapperHtml = "";
    if (this.mapperOpen) {
      const questions = s.detectedQuestions;
      if (questions.length === 0) {
        mapperHtml = `<div class="mapper"><div class="mapper-q">No membership questions detected on screen yet. Scroll to a request with answers first.</div></div>`;
      } else {
        const rowsHtml = questions
          .map((q, idx) => {
            const existing = s.questionMappings.find(
              (m) => m.questionPattern.toLowerCase() === q.toLowerCase()
            );
            const selected = existing?.targetField ?? "auto";
            const opts = MAPPABLE_FIELDS.map(
              (f) => `<option value="${f.id}" ${selected === f.id ? "selected" : ""}>${f.label}</option>`
            ).join("");
            return `
              <div>
                <div class="mapper-q">Q${idx + 1}: ${escapeHtml(q)}</div>
                <select class="select" data-map-q="${idx}" style="width:100%">${opts}</select>
              </div>
            `;
          })
          .join("");
        mapperHtml = `
          <div class="mapper">
            ${rowsHtml}
            <button class="btn btn-primary" data-action="save-mappings" style="flex:none;margin-top:4px">
              Save Question Mappings
            </button>
          </div>
        `;
      }
    }

    this.rootEl.innerHTML = `
      <div class="wrap">
        <div class="head">
          <div class="brand">
            <span class="dot"></span>
            <span class="title">Akari FB Group Collector</span>
          </div>
          <div class="row">
            <button class="icon-btn" data-action="toggle-mapper">${this.mapperOpen ? "Hide Map" : "Map Qs"}</button>
            <button class="icon-btn" data-action="minimize">—</button>
          </div>
        </div>
        <div class="body">
          <div class="group-name" title="${escapeHtml(s.groupName)}">${escapeHtml(s.groupName)}</div>

          <div class="row">
            <select class="select" data-field="job-board" title="Assign to Job Board">
              ${boardOptions}
            </select>
            <select class="select" data-field="audience" style="max-width:118px" title="Group Audience">
              ${audienceOptions}
            </select>
          </div>

          <div class="stats">
            <span>On page: <strong>${s.visibleRequestCount}</strong></span>
            <span>Session: <span class="mint">${s.syncedSessionCount}</span></span>
            <span>Queued: <span class="gold">${s.pendingQueueCount}</span></span>
          </div>

          <div class="row">
            <button class="btn btn-primary" data-action="scan" ${s.isBusy ? "disabled" : ""}>
              ${s.isBusy ? "Syncing..." : "Scan & Sync Page"}
            </button>
            <button class="btn ${s.isScrolling ? "btn-stop" : ""}" data-action="autoscroll">
              ${s.isScrolling ? "Stop Scroll" : "Auto-Scroll"}
            </button>
          </div>

          ${mapperHtml}

          ${
            this.toast
              ? `<div class="toast ${this.toast.isError ? "err" : ""}">${escapeHtml(this.toast.text)}</div>`
              : ""
          }

          <div class="foot">
            <span>Auto-capture on Approve: <strong style="color:${s.autoCaptureEnabled ? "#4be6b4" : "#9eaa95"}">${s.autoCaptureEnabled ? "ON" : "OFF"}</strong></span>
            <button class="link-btn" data-action="open-dashboard">Open Master Table</button>
          </div>
        </div>
      </div>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    if (!this.rootEl) return;

    this.rootEl.querySelector('[data-action="minimize"]')?.addEventListener("click", () => {
      this.minimized = true;
      this.render();
    });

    this.rootEl.querySelector('[data-action="toggle-mapper"]')?.addEventListener("click", () => {
      this.mapperOpen = !this.mapperOpen;
      this.render();
    });

    this.rootEl.querySelector('[data-action="scan"]')?.addEventListener("click", () => {
      void this.callbacks.onScanNow();
    });

    this.rootEl.querySelector('[data-action="autoscroll"]')?.addEventListener("click", () => {
      this.callbacks.onToggleAutoScroll();
    });

    this.rootEl.querySelector('[data-action="open-dashboard"]')?.addEventListener("click", () => {
      this.callbacks.onOpenDashboard();
    });

    const boardSel = this.rootEl.querySelector<HTMLSelectElement>('[data-field="job-board"]');
    const audSel = this.rootEl.querySelector<HTMLSelectElement>('[data-field="audience"]');

    const saveBoardOrAudience = () => {
      const nextBoard = (boardSel?.value ?? this.state.jobBoard) as JobBoardId;
      const nextAud = (audSel?.value ?? this.state.groupAudience) as GroupAudience;
      this.state.jobBoard = nextBoard;
      this.state.groupAudience = nextAud;
      void this.callbacks.onSaveGroupConfig({
        fb_group_id: this.state.groupId,
        group_name: this.state.groupName,
        group_url: this.state.groupUrl,
        job_board: nextBoard,
        group_audience: nextAud,
        question_mappings: this.state.questionMappings,
      });
    };

    boardSel?.addEventListener("change", saveBoardOrAudience);
    audSel?.addEventListener("change", saveBoardOrAudience);

    this.rootEl
      .querySelector('[data-action="save-mappings"]')
      ?.addEventListener("click", () => {
        const selects = Array.from(
          this.rootEl?.querySelectorAll<HTMLSelectElement>("[data-map-q]") ?? []
        );
        const rules: QuestionMappingRule[] = [];
        for (const sel of selects) {
          const idx = Number.parseInt(sel.dataset.mapQ ?? "0", 10);
          const qText = this.state.detectedQuestions[idx];
          const targetField = sel.value as MappableFieldId;
          if (qText && targetField !== "auto") {
            rules.push({ questionPattern: qText, targetField });
          }
        }
        this.state.questionMappings = rules;
        void this.callbacks.onSaveGroupConfig({
          fb_group_id: this.state.groupId,
          group_name: this.state.groupName,
          group_url: this.state.groupUrl,
          job_board: this.state.jobBoard,
          group_audience: this.state.groupAudience,
          question_mappings: rules,
        });
        this.mapperOpen = false;
        this.render();
      });
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
