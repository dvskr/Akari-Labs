import {
  authErrorResponse,
  checkFbLeadsAuth,
  getServiceSupabase,
  jsonWithCors,
  optionsResponse,
} from "@/lib/fb-leads/server";
import {
  cleanText,
  normalizeGroupAudience,
  normalizeJobBoard,
  sanitizeQuestionMappings,
} from "@/lib/fb-leads/parser";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  const [{ data: groups, error: groupsErr }, { data: leadCounts }] = await Promise.all([
    db.from("fb_groups").select("*").order("job_board").order("group_name"),
    db.from("fb_group_leads").select("fb_group_id"),
  ]);

  if (groupsErr) {
    return jsonWithCors(request, { error: groupsErr.message }, { status: 500 });
  }

  const countsByGroup: Record<string, number> = {};
  for (const row of leadCounts ?? []) {
    const gid = row.fb_group_id;
    if (gid) countsByGroup[gid] = (countsByGroup[gid] ?? 0) + 1;
  }

  const enriched = (groups ?? []).map((g) => ({
    ...g,
    lead_count: countsByGroup[g.fb_group_id] ?? 0,
  }));

  return jsonWithCors(request, { groups: enriched });
}

export async function POST(request: Request) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON body" }, { status: 400 });
  }

  // Allow pasting full Facebook URL or bare group ID/slug
  let fbGroupId = cleanText(body.fb_group_id, 180) ?? "";
  const rawUrl = cleanText(body.group_url, 500);
  if (!fbGroupId && rawUrl) {
    const m = rawUrl.match(/facebook\.com\/groups\/([^/?#]+)/i);
    if (m?.[1]) fbGroupId = m[1];
  }
  if (!fbGroupId) {
    return jsonWithCors(
      request,
      { error: "Provide fb_group_id or a valid Facebook group URL." },
      { status: 400 }
    );
  }

  const groupName = cleanText(body.group_name, 250) ?? `Facebook Group ${fbGroupId}`;
  const groupUrl =
    rawUrl ?? `https://www.facebook.com/groups/${encodeURIComponent(fbGroupId)}`;

  const record = {
    fb_group_id: fbGroupId,
    group_name: groupName,
    group_url: groupUrl,
    job_board: normalizeJobBoard(body.job_board, groupName),
    group_audience: normalizeGroupAudience(body.group_audience),
    question_mappings: sanitizeQuestionMappings(body.question_mappings),
    notes: cleanText(body.notes, 1000),
    is_active: body.is_active === undefined ? true : Boolean(body.is_active),
  };

  const { data, error } = await db
    .from("fb_groups")
    .upsert(record, { onConflict: "fb_group_id" })
    .select("*")
    .single();

  if (error) {
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  return jsonWithCors(request, { group: data }, { status: 201 });
}
