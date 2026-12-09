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

type RouteCtx = { params: Promise<{ id: string }> };

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function PATCH(request: Request, ctx: RouteCtx) {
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

  const patch: Record<string, unknown> = {};
  if ("group_name" in body) {
    const cleaned = cleanText(body.group_name, 250);
    if (cleaned) patch.group_name = cleaned;
  }
  if ("group_url" in body) patch.group_url = cleanText(body.group_url, 500);
  if ("job_board" in body) patch.job_board = normalizeJobBoard(body.job_board);
  if ("group_audience" in body) {
    patch.group_audience = normalizeGroupAudience(body.group_audience);
  }
  if ("question_mappings" in body) {
    patch.question_mappings = sanitizeQuestionMappings(body.question_mappings);
  }
  if ("notes" in body) patch.notes = cleanText(body.notes, 1000);
  if ("is_active" in body) patch.is_active = Boolean(body.is_active);

  if (Object.keys(patch).length === 0) {
    return jsonWithCors(request, { error: "No valid fields provided" }, { status: 400 });
  }

  const { id } = await ctx.params;
  const { data, error } = await db
    .from("fb_groups")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  // Optionally backfill existing leads in this group when reassigning its job board
  if (body.backfill_leads === true && data?.fb_group_id && patch.job_board) {
    await db
      .from("fb_group_leads")
      .update({ job_board: patch.job_board })
      .eq("fb_group_id", data.fb_group_id);
  }

  return jsonWithCors(request, { group: data });
}

export async function DELETE(request: Request, ctx: RouteCtx) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await ctx.params;
  const { error } = await db.from("fb_groups").delete().eq("id", id);
  if (error) {
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  return jsonWithCors(request, { deleted: true, id });
}
