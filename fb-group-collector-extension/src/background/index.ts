import {
  enqueueLeads,
  getGroupConfigs,
  getPendingQueue,
  getRecentLeads,
  getSettings,
  getSyncStats,
  recordRecentLeads,
  removeQueuedLeads,
  saveGroupConfigsMap,
  updateSyncStats,
  upsertSingleGroupConfig,
} from "../shared/storage";
import type { FbGroupConfig, LeadPayload, RuntimeMessage } from "../shared/types";

const FLUSH_ALARM_NAME = "akari-fb-leads-flush";
const CHUNK_SIZE = 100;

async function refreshActionBadge(): Promise<void> {
  const queue = await getPendingQueue();
  if (queue.length > 0) {
    await chrome.action.setBadgeText({ text: String(queue.length > 99 ? "99+" : queue.length) });
    await chrome.action.setBadgeBackgroundColor({ color: "#F59E0B" });
  } else {
    await chrome.action.setBadgeText({ text: "" });
  }
}

async function flushQueueToBackend(): Promise<{
  ok: boolean;
  inserted: number;
  updated: number;
  queued: number;
  error?: string;
}> {
  const settings = await getSettings();
  const queue = await getPendingQueue();

  if (queue.length === 0) {
    await refreshActionBadge();
    return { ok: true, inserted: 0, updated: 0, queued: 0 };
  }

  if (!settings.apiBaseUrl || !settings.apiSecret) {
    const msg = "Missing API URL or Secret in extension settings";
    await updateSyncStats({ lastError: msg });
    await refreshActionBadge();
    return { ok: false, inserted: 0, updated: 0, queued: queue.length, error: msg };
  }

  let totalInserted = 0;
  let totalUpdated = 0;

  for (let i = 0; i < queue.length; i += CHUNK_SIZE) {
    const chunk = queue.slice(i, i + CHUNK_SIZE);
    try {
      const res = await fetch(`${settings.apiBaseUrl}/api/fb-leads/ingest`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${settings.apiSecret}`,
        },
        body: JSON.stringify({ leads: chunk }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errText =
          typeof data?.error === "string" ? data.error : `HTTP ${res.status}`;
        await updateSyncStats({ lastError: errText });
        await refreshActionBadge();
        const remaining = await getPendingQueue();
        return {
          ok: false,
          inserted: totalInserted,
          updated: totalUpdated,
          queued: remaining.length,
          error: errText,
        };
      }

      const keys = new Set(chunk.map((l) => l.dedupe_key));
      await removeQueuedLeads(keys);
      await recordRecentLeads(chunk);

      totalInserted += Number(data.inserted ?? 0);
      totalUpdated += Number(data.updated ?? 0);
    } catch (err) {
      const errText = err instanceof Error ? err.message : "Network error";
      await updateSyncStats({ lastError: errText });
      await refreshActionBadge();
      const remaining = await getPendingQueue();
      return {
        ok: false,
        inserted: totalInserted,
        updated: totalUpdated,
        queued: remaining.length,
        error: errText,
      };
    }
  }

  await updateSyncStats({
    syncedDelta: totalInserted + totalUpdated,
    lastSyncAt: new Date().toISOString(),
    lastError: null,
  });
  await refreshActionBadge();

  return {
    ok: true,
    inserted: totalInserted,
    updated: totalUpdated,
    queued: 0,
  };
}

async function syncGroupsFromBackend(): Promise<{
  ok: boolean;
  groups?: FbGroupConfig[];
  error?: string;
}> {
  const settings = await getSettings();
  if (!settings.apiBaseUrl || !settings.apiSecret) {
    return { ok: false, error: "Configure API URL and Secret first" };
  }

  try {
    const res = await fetch(`${settings.apiBaseUrl}/api/fb-groups`, {
      method: "GET",
      headers: { Authorization: `Bearer ${settings.apiSecret}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    const groups = Array.isArray(data.groups) ? (data.groups as FbGroupConfig[]) : [];
    await saveGroupConfigsMap(groups);
    return { ok: true, groups };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

async function saveGroupConfigToBackend(group: FbGroupConfig): Promise<{
  ok: boolean;
  group?: FbGroupConfig;
  error?: string;
}> {
  await upsertSingleGroupConfig(group);
  const settings = await getSettings();
  if (!settings.apiBaseUrl || !settings.apiSecret) {
    return { ok: false, group, error: "Saved locally only (API not configured)" };
  }

  try {
    const res = await fetch(`${settings.apiBaseUrl}/api/fb-groups`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiSecret}`,
      },
      body: JSON.stringify(group),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, group, error: data.error || `HTTP ${res.status}` };
    }
    if (data.group) {
      await upsertSingleGroupConfig(data.group as FbGroupConfig);
    }
    return { ok: true, group: data.group ?? group };
  } catch (err) {
    return {
      ok: false,
      group,
      error: err instanceof Error ? err.message : "Network error",
    };
  }
}

async function testBackendConnection(
  overrideUrl?: string,
  overrideSecret?: string
): Promise<{ ok: boolean; error?: string }> {
  const settings = await getSettings();
  const baseUrl = (overrideUrl ?? settings.apiBaseUrl).trim().replace(/\/+$/, "");
  const secret = (overrideSecret ?? settings.apiSecret).trim();

  if (!baseUrl) return { ok: false, error: "Enter Backend URL" };
  if (!secret) return { ok: false, error: "Enter FB_LEADS_ADMIN_SECRET" };

  try {
    const res = await fetch(`${baseUrl}/api/fb-leads/auth`, {
      method: "GET",
      headers: { Authorization: `Bearer ${secret}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.authenticated) {
      return { ok: true };
    }
    return {
      ok: false,
      error:
        data.configured === false
          ? "Backend is missing FB_LEADS_ADMIN_SECRET env var."
          : data.error || `Auth failed (HTTP ${res.status})`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not reach backend URL",
    };
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(FLUSH_ALARM_NAME, { periodInMinutes: 2 });
  void refreshActionBadge();
  void syncGroupsFromBackend();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(FLUSH_ALARM_NAME, { periodInMinutes: 2 });
  void refreshActionBadge();
  void flushQueueToBackend();
  void syncGroupsFromBackend();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === FLUSH_ALARM_NAME) {
    void flushQueueToBackend();
  }
});

chrome.runtime.onMessage.addListener((msg: RuntimeMessage, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case "CAPTURE_LEADS": {
        const incoming: LeadPayload[] = Array.isArray(msg.leads) ? msg.leads : [];
        if (incoming.length === 0) {
          sendResponse({ ok: true, inserted: 0, updated: 0, queued: 0 });
          return;
        }
        await enqueueLeads(incoming);
        await refreshActionBadge();
        const result = await flushQueueToBackend();
        sendResponse(result);
        return;
      }
      case "FLUSH_QUEUE": {
        const result = await flushQueueToBackend();
        sendResponse(result);
        return;
      }
      case "SYNC_GROUPS": {
        const result = await syncGroupsFromBackend();
        sendResponse(result);
        return;
      }
      case "SAVE_GROUP_CONFIG": {
        const result = await saveGroupConfigToBackend(msg.group);
        sendResponse(result);
        return;
      }
      case "TEST_CONNECTION": {
        const result = await testBackendConnection(msg.apiBaseUrl, msg.apiSecret);
        sendResponse(result);
        return;
      }
      case "GET_STATUS": {
        const [settings, stats, groups, recent, queue] = await Promise.all([
          getSettings(),
          getSyncStats(),
          getGroupConfigs(),
          getRecentLeads(),
          getPendingQueue(),
        ]);
        sendResponse({
          ok: true,
          settings,
          stats,
          groups: Object.values(groups),
          recent,
          queue,
        });
        return;
      }
      default:
        sendResponse({ ok: false, error: "Unhandled message type" });
    }
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : "Background error",
    });
  });

  return true;
});
