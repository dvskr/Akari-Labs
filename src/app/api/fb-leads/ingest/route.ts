import {
  authErrorResponse,
  checkFbLeadsAuth,
  getServiceSupabase,
  jsonWithCors,
  optionsResponse,
} from "@/lib/fb-leads/server";
import {
  cleanText,
  normalizeAndParseLead,
  normalizeGroupAudience,
  normalizeJobBoard,
  type NormalizedLeadForUpsert,
} from "@/lib/fb-leads/parser";
import type {
  FbGroupLeadRecord,
  FbGroupRecord,
  IngestLeadPayload,
  QuestionMappingRule,
} from "@/lib/fb-leads/types";

const MAX_BATCH_SIZE = 200;

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

function mergeWithExisting(
  existing: FbGroupLeadRecord,
  incoming: NormalizedLeadForUpsert
): NormalizedLeadForUpsert {
  const approvalRank = { pending: 0, approved: 1, declined: 1 } as const;
  const keepStatus =
    approvalRank[incoming.fb_approval_status] >= approvalRank[existing.fb_approval_status]
      ? incoming.fb_approval_status
      : existing.fb_approval_status;

  const keepTrigger =
    existing.capture_trigger === "manual_scan" && incoming.capture_trigger !== "manual_scan"
      ? incoming.capture_trigger
      : existing.capture_trigger;

  const hasExistingRaw = Array.isArray(existing.raw_answers) && existing.raw_answers.length > 0;
  const useIncomingRaw = !hasExistingRaw && incoming.raw_answers.length > 0;

  return {
    dedupe_key: existing.dedupe_key,
    job_board:
      existing.job_board !== "other" ? existing.job_board : incoming.job_board,
    fb_group_id: existing.fb_group_id,
    fb_group_name: existing.fb_group_name ?? incoming.fb_group_name,
    fb_group_url: existing.fb_group_url ?? incoming.fb_group_url,
    fb_user_id: existing.fb_user_id ?? incoming.fb_user_id,
    fb_profile_url: existing.fb_profile_url ?? incoming.fb_profile_url,
    full_name:
      existing.full_name && existing.full_name !== "Unknown Member"
        ? existing.full_name
        : incoming.full_name,
    fb_joined_text: existing.fb_joined_text ?? incoming.fb_joined_text,
    fb_requested_at: existing.fb_requested_at ?? incoming.fb_requested_at,
    phone: existing.phone ?? incoming.phone,
    location: existing.location ?? incoming.location,
    newsletter_email: existing.newsletter_email ?? incoming.newsletter_email,
    newsletter_opt_in: existing.newsletter_opt_in || incoming.newsletter_opt_in,
    member_type:
      existing.member_type !== "unknown" ? existing.member_type : incoming.member_type,
    job_seeker_category: existing.job_seeker_category ?? incoming.job_seeker_category,
    job_seeker_status: existing.job_seeker_status ?? incoming.job_seeker_status,
    job_seeker_experience: existing.job_seeker_experience ?? incoming.job_seeker_experience,
    employer_category: existing.employer_category ?? incoming.employer_category,
    employer_email: existing.employer_email ?? incoming.employer_email,
    employer_company: existing.employer_company ?? incoming.employer_company,
    employer_hiring_roles: existing.employer_hiring_roles ?? incoming.employer_hiring_roles,
    question_1: useIncomingRaw ? incoming.question_1 : existing.question_1 ?? incoming.question_1,
    answer_1: useIncomingRaw ? incoming.answer_1 : existing.answer_1 ?? incoming.answer_1,
    question_2: useIncomingRaw ? incoming.question_2 : existing.question_2 ?? incoming.question_2,
    answer_2: useIncomingRaw ? incoming.answer_2 : existing.answer_2 ?? incoming.answer_2,
    question_3: useIncomingRaw ? incoming.question_3 : existing.question_3 ?? incoming.question_3,
    answer_3: useIncomingRaw ? incoming.answer_3 : existing.answer_3 ?? incoming.answer_3,
    raw_answers: useIncomingRaw ? incoming.raw_answers : existing.raw_answers,
    capture_trigger: keepTrigger,
    fb_approval_status: keepStatus,
    notes: existing.notes ?? incoming.notes,
    tags: Array.from(new Set([...(existing.tags ?? []), ...(incoming.tags ?? [])])),
    captured_by: existing.captured_by ?? incoming.captured_by,
    captured_at: existing.captured_at ?? incoming.captured_at,
  };
}

export async function POST(request: Request) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(
      request,
      { error: "Supabase service-role credentials are not configured." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON body" }, { status: 400 });
  }

  let rawLeads: IngestLeadPayload[] = [];
  if (Array.isArray(body)) {
    rawLeads = body as IngestLeadPayload[];
  } else if (typeof body === "object" && body !== null) {
    const obj = body as Record<string, unknown>;
    if (Array.isArray(obj.leads)) {
      rawLeads = obj.leads as IngestLeadPayload[];
    } else if (typeof obj.full_name === "string" || typeof obj.fb_group_id === "string") {
      rawLeads = [obj as unknown as IngestLeadPayload];
    }
  }

  if (rawLeads.length === 0) {
    return jsonWithCors(
      request,
      { error: "Provide at least one lead in `leads: [...]` or as a single lead object." },
      { status: 400 }
    );
  }
  if (rawLeads.length > MAX_BATCH_SIZE) {
    return jsonWithCors(
      request,
      { error: `Batch too large (max ${MAX_BATCH_SIZE} leads per request).` },
      { status: 400 }
    );
  }

  // Look up registered group configurations for all group IDs in this batch
  const groupIds = Array.from(
    new Set(
      rawLeads
        .map((l) => cleanText(l?.fb_group_id, 180))
        .filter((id): id is string => Boolean(id))
    )
  );

  const groupMap = new Map<string, FbGroupRecord>();
  if (groupIds.length > 0) {
    const { data: groups } = await db
      .from("fb_groups")
      .select("*")
      .in("fb_group_id", groupIds);
    for (const g of (groups ?? []) as FbGroupRecord[]) {
      groupMap.set(g.fb_group_id, g);
    }
  }

  // Auto-register any unseen groups so they appear in the admin Groups manager
  const unseenGroupsToInsert: Array<{
    fb_group_id: string;
    group_name: string;
    group_url: string | null;
    job_board: string;
    group_audience: string;
  }> = [];
  const seenNewGroupIds = new Set<string>();

  const parsedMap = new Map<string, NormalizedLeadForUpsert>();
  const errors: Array<{ index: number; error: string }> = [];

  rawLeads.forEach((raw, idx) => {
    if (!raw || typeof raw !== "object") {
      errors.push({ index: idx, error: "Lead item must be an object" });
      return;
    }
    const groupId = cleanText(raw.fb_group_id, 180);
    const fullName = cleanText(raw.full_name, 200);
    if (!groupId || !fullName) {
      errors.push({
        index: idx,
        error: "Both `fb_group_id` and `full_name` are required.",
      });
      return;
    }

    const groupCfg = groupMap.get(groupId);
    const mappings: QuestionMappingRule[] = Array.isArray(groupCfg?.question_mappings)
      ? groupCfg.question_mappings
      : [];

    const normalized = normalizeAndParseLead(raw, {
      groupJobBoard: groupCfg?.job_board,
      groupAudience: groupCfg?.group_audience,
      questionMappings: mappings,
    });

    if (!groupCfg && !seenNewGroupIds.has(groupId)) {
      seenNewGroupIds.add(groupId);
      unseenGroupsToInsert.push({
        fb_group_id: groupId,
        group_name: normalized.fb_group_name || `Facebook Group ${groupId}`,
        group_url: normalized.fb_group_url,
        job_board: normalizeJobBoard(raw.job_board, normalized.fb_group_name),
        group_audience: normalizeGroupAudience(raw.group_audience),
      });
    }

    // Deduplicate within the incoming batch itself (latest entry wins non-empty fields)
    const inBatch = parsedMap.get(normalized.dedupe_key);
    if (!inBatch) {
      parsedMap.set(normalized.dedupe_key, normalized);
    } else {
      parsedMap.set(
        normalized.dedupe_key,
        mergeWithExisting(
          {
            ...inBatch,
            id: "",
            board_synced_at: null,
            created_at: inBatch.captured_at,
            updated_at: inBatch.captured_at,
          },
          normalized
        )
      );
    }
  });

  if (unseenGroupsToInsert.length > 0) {
    await db
      .from("fb_groups")
      .upsert(unseenGroupsToInsert, { onConflict: "fb_group_id", ignoreDuplicates: true });
  }

  const dedupeKeys = Array.from(parsedMap.keys());
  if (dedupeKeys.length === 0) {
    return jsonWithCors(
      request,
      { inserted: 0, updated: 0, total: 0, errors },
      { status: 400 }
    );
  }

  // Fetch existing leads so we perform non-destructive merges
  const { data: existingRows, error: fetchErr } = await db
    .from("fb_group_leads")
    .select("*")
    .in("dedupe_key", dedupeKeys);

  if (fetchErr) {
    console.error("fb-leads ingest fetch error:", fetchErr.message);
    return jsonWithCors(
      request,
      { error: "Database lookup failed while checking duplicates." },
      { status: 500 }
    );
  }

  const existingByKey = new Map<string, FbGroupLeadRecord>();
  for (const row of (existingRows ?? []) as FbGroupLeadRecord[]) {
    existingByKey.set(row.dedupe_key, row);
  }

  const rowsToUpsert: NormalizedLeadForUpsert[] = [];
  let inserted = 0;
  let updated = 0;
  const newEmployerLeads: NormalizedLeadForUpsert[] = [];

  for (const [key, lead] of parsedMap.entries()) {
    const existing = existingByKey.get(key);
    if (existing) {
      rowsToUpsert.push(mergeWithExisting(existing, lead));
      updated += 1;
    } else {
      rowsToUpsert.push(lead);
      inserted += 1;
      if (lead.member_type === "employer" || lead.member_type === "both") {
        newEmployerLeads.push(lead);
      }
    }
  }

  const { data: savedRows, error: upsertErr } = await db
    .from("fb_group_leads")
    .upsert(rowsToUpsert, { onConflict: "dedupe_key" })
    .select("id, dedupe_key, full_name, job_board, member_type, fb_approval_status");

  if (upsertErr) {
    console.error("fb-leads ingest upsert error:", upsertErr.message);
    return jsonWithCors(
      request,
      { error: `Failed to save leads: ${upsertErr.message}` },
      { status: 500 }
    );
  }

  // Optional Discord ping for brand-new employer leads when explicitly enabled
  const webhookUrl = process.env.DISCORD_WEBHOOK;
  if (
    webhookUrl &&
    process.env.FB_LEADS_NOTIFY_EMPLOYERS === "true" &&
    newEmployerLeads.length > 0
  ) {
    const preview = newEmployerLeads.slice(0, 5);
    try {
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allowed_mentions: { parse: [] },
          embeds: preview.map((lead) => ({
            title: `New FB Group Employer Lead (${lead.job_board.toUpperCase()})`,
            color: 0x4be6b4,
            fields: [
              { name: "Name", value: lead.full_name, inline: true },
              { name: "Company", value: lead.employer_company || "—", inline: true },
              { name: "Email", value: lead.employer_email || lead.newsletter_email || "—", inline: true },
              { name: "Category", value: lead.employer_category || "—", inline: true },
              { name: "Group", value: lead.fb_group_name || lead.fb_group_id, inline: true },
            ],
            timestamp: new Date().toISOString(),
          })),
        }),
        signal: AbortSignal.timeout(4000),
      });
    } catch {
      console.error("fb-leads: Discord employer notification failed");
    }
  }

  return jsonWithCors(request, {
    ok: true,
    inserted,
    updated,
    total: rowsToUpsert.length,
    errors,
    leads: savedRows ?? [],
  });
}
