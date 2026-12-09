import {
  DEFAULT_SETTINGS,
  type ExtensionSettings,
  type FbGroupConfig,
  type LeadPayload,
  type SyncStatusSummary,
} from "./types";

const KEYS = {
  SETTINGS: "akari_fb_settings",
  GROUPS: "akari_fb_groups",
  QUEUE: "akari_fb_pending_queue",
  RECENT: "akari_fb_recent_leads",
  STATS: "akari_fb_sync_stats",
} as const;

interface StoredStats {
  syncedTotal: number;
  syncedToday: number;
  todayDate: string;
  lastSyncAt: string | null;
  lastError: string | null;
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getSettings(): Promise<ExtensionSettings> {
  const res = await chrome.storage.local.get(KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(res[KEYS.SETTINGS] ?? {}) };
}

export async function saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    ...patch,
    apiBaseUrl: (patch.apiBaseUrl ?? current.apiBaseUrl).trim().replace(/\/+$/, ""),
  };
  await chrome.storage.local.set({ [KEYS.SETTINGS]: next });
  return next;
}

export async function getGroupConfigs(): Promise<Record<string, FbGroupConfig>> {
  const res = await chrome.storage.local.get(KEYS.GROUPS);
  return (res[KEYS.GROUPS] as Record<string, FbGroupConfig>) ?? {};
}

export async function saveGroupConfigsMap(groups: FbGroupConfig[]): Promise<Record<string, FbGroupConfig>> {
  const current = await getGroupConfigs();
  const next: Record<string, FbGroupConfig> = { ...current };
  for (const g of groups) {
    if (g.fb_group_id) next[g.fb_group_id] = g;
  }
  await chrome.storage.local.set({ [KEYS.GROUPS]: next });
  return next;
}

export async function upsertSingleGroupConfig(group: FbGroupConfig): Promise<Record<string, FbGroupConfig>> {
  const current = await getGroupConfigs();
  const next = { ...current, [group.fb_group_id]: group };
  await chrome.storage.local.set({ [KEYS.GROUPS]: next });
  return next;
}

export async function getPendingQueue(): Promise<LeadPayload[]> {
  const res = await chrome.storage.local.get(KEYS.QUEUE);
  return Array.isArray(res[KEYS.QUEUE]) ? (res[KEYS.QUEUE] as LeadPayload[]) : [];
}

export async function enqueueLeads(incoming: LeadPayload[]): Promise<LeadPayload[]> {
  const current = await getPendingQueue();
  const byKey = new Map<string, LeadPayload>();
  for (const item of current) byKey.set(item.dedupe_key, item);
  for (const item of incoming) byKey.set(item.dedupe_key, item);
  const next = Array.from(byKey.values());
  await chrome.storage.local.set({ [KEYS.QUEUE]: next });
  return next;
}

export async function removeQueuedLeads(dedupeKeys: Set<string>): Promise<LeadPayload[]> {
  const current = await getPendingQueue();
  const next = current.filter((l) => !dedupeKeys.has(l.dedupe_key));
  await chrome.storage.local.set({ [KEYS.QUEUE]: next });
  return next;
}

export async function getRecentLeads(): Promise<LeadPayload[]> {
  const res = await chrome.storage.local.get(KEYS.RECENT);
  return Array.isArray(res[KEYS.RECENT]) ? (res[KEYS.RECENT] as LeadPayload[]) : [];
}

export async function recordRecentLeads(synced: LeadPayload[]): Promise<void> {
  const current = await getRecentLeads();
  const byKey = new Map<string, LeadPayload>();
  for (const l of synced) byKey.set(l.dedupe_key, l);
  for (const l of current) {
    if (!byKey.has(l.dedupe_key)) byKey.set(l.dedupe_key, l);
  }
  const trimmed = Array.from(byKey.values()).slice(0, 150);
  await chrome.storage.local.set({ [KEYS.RECENT]: trimmed });
}

export async function getSyncStats(): Promise<SyncStatusSummary> {
  const [res, queue] = await Promise.all([
    chrome.storage.local.get(KEYS.STATS),
    getPendingQueue(),
  ]);
  const stored = (res[KEYS.STATS] as StoredStats | undefined) ?? {
    syncedTotal: 0,
    syncedToday: 0,
    todayDate: todayStamp(),
    lastSyncAt: null,
    lastError: null,
  };
  const today = todayStamp();
  return {
    pendingCount: queue.length,
    syncedTotal: stored.syncedTotal ?? 0,
    syncedToday: stored.todayDate === today ? stored.syncedToday ?? 0 : 0,
    lastSyncAt: stored.lastSyncAt ?? null,
    lastError: stored.lastError ?? null,
  };
}

export async function updateSyncStats(delta: {
  syncedDelta?: number;
  lastSyncAt?: string | null;
  lastError?: string | null;
}): Promise<SyncStatusSummary> {
  const res = await chrome.storage.local.get(KEYS.STATS);
  const today = todayStamp();
  const prev = (res[KEYS.STATS] as StoredStats | undefined) ?? {
    syncedTotal: 0,
    syncedToday: 0,
    todayDate: today,
    lastSyncAt: null,
    lastError: null,
  };
  const prevTodayCount = prev.todayDate === today ? prev.syncedToday : 0;
  const next: StoredStats = {
    syncedTotal: prev.syncedTotal + (delta.syncedDelta ?? 0),
    syncedToday: prevTodayCount + (delta.syncedDelta ?? 0),
    todayDate: today,
    lastSyncAt: delta.lastSyncAt !== undefined ? delta.lastSyncAt : prev.lastSyncAt,
    lastError: delta.lastError !== undefined ? delta.lastError : prev.lastError,
  };
  await chrome.storage.local.set({ [KEYS.STATS]: next });
  const queue = await getPendingQueue();
  return {
    pendingCount: queue.length,
    syncedTotal: next.syncedTotal,
    syncedToday: next.syncedToday,
    lastSyncAt: next.lastSyncAt,
    lastError: next.lastError,
  };
}
