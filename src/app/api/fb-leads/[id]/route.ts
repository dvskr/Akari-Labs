import {
  authErrorResponse,
  checkFbLeadsAuth,
  getServiceSupabase,
  jsonWithCors,
  optionsResponse,
} from "@/lib/fb-leads/server";
import {
  cleanText,
  normalizeApprovalStatus,
  normalizeJobBoard,
  normalizeMemberType,
} from "@/lib/fb-leads/parser";

type RouteCtx = { params: Promise<{ id: string }> };

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request, ctx: RouteCtx) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await ctx.params;
  const { data, error } = await db.from("fb_group_leads").select("*").eq("id", id).single();
  if (error || !data) {
    return jsonWithCors(request, { error: "Lead not found" }, { status: 404 });
  }
  return jsonWithCors(request, { lead: data });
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

  if ("job_board" in body) patch.job_board = normalizeJobBoard(body.job_board);
  if ("member_type" in body) patch.member_type = normalizeMemberType(body.member_type);
  if ("fb_approval_status" in body) {
    patch.fb_approval_status = normalizeApprovalStatus(body.fb_approval_status);
  }
  if ("full_name" in body) {
    const cleaned = cleanText(body.full_name, 200);
    if (cleaned) patch.full_name = cleaned;
  }
  if ("phone" in body) patch.phone = cleanText(body.phone, 60);
  if ("location" in body) patch.location = cleanText(body.location, 200);
  if ("newsletter_email" in body) {
    patch.newsletter_email = cleanText(body.newsletter_email, 254)?.toLowerCase() ?? null;
  }
  if ("newsletter_opt_in" in body) {
    patch.newsletter_opt_in = Boolean(body.newsletter_opt_in);
  }
  if ("job_seeker_category" in body) {
    patch.job_seeker_category = cleanText(body.job_seeker_category, 200);
  }
  if ("job_seeker_status" in body) {
    patch.job_seeker_status = cleanText(body.job_seeker_status, 200);
  }
  if ("job_seeker_experience" in body) {
    patch.job_seeker_experience = cleanText(body.job_seeker_experience, 200);
  }
  if ("employer_category" in body) {
    patch.employer_category = cleanText(body.employer_category, 200);
  }
  if ("employer_email" in body) {
    patch.employer_email = cleanText(body.employer_email, 254)?.toLowerCase() ?? null;
  }
  if ("employer_company" in body) {
    patch.employer_company = cleanText(body.employer_company, 200);
  }
  if ("employer_hiring_roles" in body) {
    patch.employer_hiring_roles = cleanText(body.employer_hiring_roles, 300);
  }
  if ("notes" in body) patch.notes = cleanText(body.notes, 2000);
  if ("tags" in body && Array.isArray(body.tags)) {
    patch.tags = Array.from(
      new Set(
        body.tags
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 20)
      )
    );
  }

  if (Object.keys(patch).length === 0) {
    return jsonWithCors(request, { error: "No valid fields provided" }, { status: 400 });
  }

  const { id } = await ctx.params;
  const { data, error } = await db
    .from("fb_group_leads")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    console.error("fb-leads patch error:", error.message);
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  return jsonWithCors(request, { lead: data });
}

export async function DELETE(request: Request, ctx: RouteCtx) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  const { id } = await ctx.params;
  const { error } = await db.from("fb_group_leads").delete().eq("id", id);
  if (error) {
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  return jsonWithCors(request, { deleted: true, id });
}
