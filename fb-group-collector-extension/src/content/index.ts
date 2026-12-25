import { buildLeadPayload, inferJobBoardFromGroupName } from "../shared/parser";
import { getGroupConfigs, getSettings, getSyncStats } from "../shared/storage";
import type {
  ExtensionSettings,
  FbGroupConfig,
  JobBoardId,
  LeadPayload,
  RuntimeMessage,
} from "../shared/types";
import { FloatingCollectorBar } from "./floatingBar";
import {
  collectUniqueQuestions,
  extractGroupContext,
  findCardForButton,
  isApproveAllButton,
  isMemberRequestsUrl,
  isSingleApproveButton,
  isSingleDeclineButton,
  parseMemberRequestCard,
  scrapeAllVisibleRequests,
  type GroupPageContext,
} from "./scraper";

let activeCtx: GroupPageContext | null = null;
let bar: FloatingCollectorBar | null = null;
let settingsCache: ExtensionSettings | null = null;
let groupsCache: Record<string, FbGroupConfig> = {};
let sessionSyncedCount = 0;
let autoScrollTimer: number | null = null;
let lastHref = "";
let domRefreshTimer: number | null = null;
let lastApproveAllTs = 0;

async function reloadLocalState(): Promise<void> {
  const [settings, groups] = await Promise.all([getSettings(), getGroupConfigs()]);
  settingsCache = settings;
  groupsCache = groups;
}

function resolveGroupConfig(ctx: GroupPageContext): FbGroupConfig {
  const saved = groupsCache[ctx.fbGroupId];
  if (saved) return saved;
  return {
    fb_group_id: ctx.fbGroupId,
    group_name: ctx.fbGroupName,
    group_url: ctx.fbGroupUrl,
    job_board: inferJobBoardFromGroupName(ctx.fbGroupName),
    group_audience: "mixed",
    question_mappings: [],
  };
}

async function sendLeadsToBackground(leads: LeadPayload[]): Promise<{
  ok: boolean;
  inserted?: number;
  updated?: number;
  queued?: number;
  error?: string;
}> {
  if (leads.length === 0) return { ok: true, inserted: 0, updated: 0 };
  try {
    const res = await chrome.runtime.sendMessage({
      type: "CAPTURE_LEADS",
      leads,
    } satisfies RuntimeMessage);
    const stats = await getSyncStats();
    if (res?.ok) {
      sessionSyncedCount += leads.length;
      bar?.update({
        syncedSessionCount: sessionSyncedCount,
        pendingQueueCount: stats.pendingCount,
      });
    } else {
      bar?.update({ pendingQueueCount: stats.pendingCount });
    }
    return res ?? { ok: false, error: "No response from background worker" };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Extension messaging error",
    };
  }
}

async function scanAndSyncCurrentPage(
  trigger: "manual_scan" | "approve_all" = "manual_scan"
): Promise<{ count: number; ok: boolean; message: string }> {
  await reloadLocalState();
  const { ctx, cards } = scrapeAllVisibleRequests(document, window.location.href);
  if (!ctx) {
    return { count: 0, ok: false, message: "Not on a Facebook Group Member Requests page." };
  }

  activeCtx = ctx;
  const groupCfg = resolveGroupConfig(ctx);

  if (cards.length === 0) {
    bar?.showToast("No member request cards visible on page.", true);
    return { count: 0, ok: true, message: "No member requests visible on page." };
  }

  bar?.update({ isBusy: true });
  const payloads = cards.map((card) =>
    buildLeadPayload(card, {
      groupConfig: groupCfg,
      trigger,
      approvalStatus: trigger === "approve_all" ? "approved" : "pending",
    })
  );

  const res = await sendLeadsToBackground(payloads);
  bar?.update({ isBusy: false });

  if (res.ok) {
    const msg =
      res.queued && !res.inserted && !res.updated
        ? `Saved ${payloads.length} to offline queue (configure API key in popup)`
        : `Synced ${payloads.length} requests (${res.inserted ?? 0} new, ${res.updated ?? 0} updated) → ${groupCfg.job_board.toUpperCase()}`;
    bar?.showToast(msg, Boolean(res.error));
    return { count: payloads.length, ok: true, message: msg };
  }

  const errMsg = res.error
    ? `Queued ${payloads.length} offline (${res.error})`
    : `Queued ${payloads.length} leads offline`;
  bar?.showToast(errMsg, true);
  return { count: payloads.length, ok: false, message: errMsg };
}

function stopAutoScroll(): void {
  if (autoScrollTimer !== null) {
    window.clearInterval(autoScrollTimer);
    autoScrollTimer = null;
  }
  bar?.update({ isScrolling: false });
}

function toggleAutoScroll(): void {
  if (autoScrollTimer !== null) {
    stopAutoScroll();
    bar?.showToast("Auto-scroll stopped.");
    return;
  }

  bar?.update({ isScrolling: true });
  bar?.showToast("Auto-scrolling & collecting visible requests...");

  let staleTicks = 0;
  let lastCount = 0;

  autoScrollTimer = window.setInterval(async () => {
    if (!isMemberRequestsUrl(window.location.href)) {
      stopAutoScroll();
      return;
    }
    window.scrollBy({ top: Math.round(window.innerHeight * 0.85), behavior: "smooth" });
    const { cards } = scrapeAllVisibleRequests(document, window.location.href);
    if (cards.length > lastCount) {
      staleTicks = 0;
      lastCount = cards.length;
      await scanAndSyncCurrentPage("manual_scan");
    } else {
      staleTicks += 1;
      if (staleTicks >= 4) {
        await scanAndSyncCurrentPage("manual_scan");
        stopAutoScroll();
        bar?.showToast(`Finished scrolling (${lastCount} requests collected).`);
      }
    }
  }, 2200);
}

async function refreshPageMetrics(): Promise<void> {
  if (!activeCtx || !bar) return;
  const { ctx, cards } = scrapeAllVisibleRequests(document, window.location.href);
  if (ctx) activeCtx = ctx;
  const stats = await getSyncStats();
  const groupCfg = resolveGroupConfig(activeCtx);

  bar.update({
    groupName: activeCtx.fbGroupName,
    jobBoard: groupCfg.job_board,
    groupAudience: groupCfg.group_audience,
    questionMappings: groupCfg.question_mappings,
    detectedQuestions: collectUniqueQuestions(cards),
    visibleRequestCount: cards.length,
    pendingQueueCount: stats.pendingCount,
    autoCaptureEnabled: settingsCache?.autoCaptureOnApprove ?? true,
  });
}

async function mountForCurrentPage(): Promise<void> {
  await reloadLocalState();
  const ctx = extractGroupContext(document, window.location.href);
  if (!ctx) return;

  activeCtx = ctx;
  const groupCfg = resolveGroupConfig(ctx);
  const { cards } = scrapeAllVisibleRequests(document, window.location.href);
  const stats = await getSyncStats();

  if (settingsCache?.showFloatingBar === false) {
    bar?.unmount();
    bar = null;
    return;
  }

  if (!bar) {
    bar = new FloatingCollectorBar(
      {
        groupId: ctx.fbGroupId,
        groupName: ctx.fbGroupName,
        groupUrl: ctx.fbGroupUrl,
        jobBoard: groupCfg.job_board as JobBoardId,
        groupAudience: groupCfg.group_audience,
        questionMappings: groupCfg.question_mappings,
        detectedQuestions: collectUniqueQuestions(cards),
        visibleRequestCount: cards.length,
        syncedSessionCount: sessionSyncedCount,
        pendingQueueCount: stats.pendingCount,
        autoCaptureEnabled: settingsCache?.autoCaptureOnApprove ?? true,
        isScrolling: false,
        isBusy: false,
      },
      {
        onScanNow: async () => {
          await scanAndSyncCurrentPage("manual_scan");
        },
        onToggleAutoScroll: () => toggleAutoScroll(),
        onSaveGroupConfig: async (cfg) => {
          groupsCache[cfg.fb_group_id] = cfg;
          const res = await chrome.runtime.sendMessage({
            type: "SAVE_GROUP_CONFIG",
            group: cfg,
          } satisfies RuntimeMessage);
          if (res?.ok) {
            bar?.showToast(`Saved group → ${cfg.job_board.toUpperCase()}`);
          } else {
            bar?.showToast("Saved group locally (sync will retry)", true);
          }
        },
        onOpenDashboard: () => {
          const base = (settingsCache?.apiBaseUrl || "https://akarilabs.net").replace(/\/+$/, "");
          window.open(`${base}/admin/fb-leads`, "_blank", "noopener,noreferrer");
        },
      }
    );
    bar.mount();
  } else {
    await refreshPageMetrics();
  }
}

function unmountIfInactive(): void {
  stopAutoScroll();
  bar?.unmount();
  bar = null;
  activeCtx = null;
}

/**
 * Capture-phase click listener so we snapshot the member card BEFORE
 * Facebook's React handlers mutate or remove the card from the DOM.
 */
function onDocumentClickCapture(event: MouseEvent): void {
  if (!isMemberRequestsUrl(window.location.href)) return;
  const target = event.target as HTMLElement | null;
  if (!target) return;

  // Ignore clicks inside our own Shadow DOM floating bar
  if (target.closest("#akari-fb-collector-host")) return;

  const button = target.closest<HTMLElement>('[role="button"], button');
  if (!button) return;

  const ctx = extractGroupContext(document, window.location.href);
  if (!ctx) return;
  activeCtx = ctx;

  const groupCfg = resolveGroupConfig(ctx);

  // 1. Single "Approve" button click
  if (isSingleApproveButton(button)) {
    if (settingsCache && !settingsCache.autoCaptureOnApprove) return;
    const cardEl = findCardForButton(button);
    if (!cardEl) return;
    const scraped = parseMemberRequestCard(cardEl, ctx);
    if (!scraped) return;

    const payload = buildLeadPayload(scraped, {
      groupConfig: groupCfg,
      trigger: "approve",
      approvalStatus: "approved",
    });

    void sendLeadsToBackground([payload]).then((res) => {
      if (res.ok) {
        bar?.showToast(
          `Captured ${payload.full_name} → ${payload.job_board.toUpperCase()} (${payload.member_type.replace("_", " ")})`
        );
      } else {
        bar?.showToast(`Queued ${payload.full_name} offline`, true);
      }
    });
    return;
  }

  // 2. "Approve all" button click (deduped across toolbar + confirm modal)
  if (isApproveAllButton(button)) {
    if (settingsCache && !settingsCache.autoCaptureOnApproveAll) return;
    const now = Date.now();
    if (now - lastApproveAllTs < 2500) return;
    lastApproveAllTs = now;
    void scanAndSyncCurrentPage("approve_all");
    return;
  }

  // 3. Optional "Decline" button click
  if (isSingleDeclineButton(button) && settingsCache?.captureOnDecline) {
    const cardEl = findCardForButton(button);
    if (!cardEl) return;
    const scraped = parseMemberRequestCard(cardEl, ctx);
    if (!scraped) return;

    const payload = buildLeadPayload(scraped, {
      groupConfig: groupCfg,
      trigger: "decline",
      approvalStatus: "declined",
    });
    void sendLeadsToBackground([payload]);
  }
}

function handleNavigationCheck(): void {
  const href = window.location.href;
  const onRequestsPage = isMemberRequestsUrl(href);

  if (href !== lastHref) {
    lastHref = href;
    if (onRequestsPage) {
      sessionSyncedCount = 0;
      // Let Facebook finish rendering initial cards, then mount
      window.setTimeout(() => void mountForCurrentPage(), 900);
    } else {
      unmountIfInactive();
    }
  } else if (onRequestsPage && !bar && settingsCache?.showFloatingBar !== false) {
    void mountForCurrentPage();
  }
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  if (msg.type === "TRIGGER_PAGE_SCAN") {
    void scanAndSyncCurrentPage("manual_scan").then(sendResponse);
    return true;
  }
  if (msg.type === "GET_PAGE_CONTEXT") {
    const onPage = isMemberRequestsUrl(window.location.href);
    const { ctx, cards } = onPage
      ? scrapeAllVisibleRequests(document, window.location.href)
      : { ctx: null, cards: [] };
    sendResponse({
      onMemberRequestsPage: onPage,
      group: ctx ? resolveGroupConfig(ctx) : null,
      visibleCount: cards.length,
      detectedQuestions: collectUniqueQuestions(cards),
    });
    return false;
  }
  return false;
});

// React to storage updates from popup (settings / group configs)
chrome.storage.onChanged.addListener(() => {
  void reloadLocalState().then(() => {
    if (isMemberRequestsUrl(window.location.href)) {
      if (settingsCache?.showFloatingBar === false) {
        bar?.unmount();
        bar = null;
      } else {
        void mountForCurrentPage();
      }
    }
  });
});

// Observe DOM mutations on Member Requests page to keep request counter fresh
const domObserver = new MutationObserver(() => {
  if (!isMemberRequestsUrl(window.location.href)) return;
  if (domRefreshTimer !== null) return;
  domRefreshTimer = window.setTimeout(() => {
    domRefreshTimer = null;
    void refreshPageMetrics();
  }, 1000);
});

// Bootstrap
void reloadLocalState().then(() => {
  document.addEventListener("click", onDocumentClickCapture, true);
  window.addEventListener("popstate", handleNavigationCheck);
  domObserver.observe(document.documentElement, { childList: true, subtree: true });
  handleNavigationCheck();
  window.setInterval(handleNavigationCheck, 1000);
});
