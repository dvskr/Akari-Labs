import {
  authErrorResponse,
  checkFbLeadsAuth,
  getServiceSupabase,
  jsonWithCors,
  optionsResponse,
} from "@/lib/fb-leads/server";
import { cleanText, normalizeAndParseLead } from "@/lib/fb-leads/parser";
import {
  APPROVAL_STATUSES,
  JOB_BOARD_IDS,
  JOB_BOARDS,
  MEMBER_TYPES,
  type IngestLeadPayload,
} from "@/lib/fb-leads/types";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

function sanitizeSearchTerm(q: string): string {
  // Strip PostgREST filter syntax characters so `.or(...)` cannot be broken
  return q.replace(/[(),%*"'\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

export async function GET(request: Request) {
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

  const { searchParams } = new URL(request.url);
  const jobBoard = (searchParams.get("job_board") ?? "all").toLowerCase();
  const fbGroupId = searchParams.get("fb_group_id") ?? "all";
  const memberType = (searchParams.get("member_type") ?? "all").toLowerCase();
  const approvalStatus = (searchParams.get("approval_status") ?? "all").toLowerCase();
  const hasEmail = (searchParams.get("has_email") ?? "all").toLowerCase();
  const q = sanitizeSearchTerm(searchParams.get("q") ?? "");

  const page = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);
  const limit = Math.min(
    200,
    Math.max(1, Number.parseInt(searchParams.get("limit") ?? "50", 10) || 50)
  );
  const sortParam = searchParams.get("sort") ?? "captured_at";
  const sortColumn = ["captured_at", "created_at", "full_name"].includes(sortParam)
    ? sortParam
    : "captured_at";
  const ascending = searchParams.get("dir") === "asc";

  let query = db.from("fb_group_leads").select("*", { count: "exact" });

  if (jobBoard !== "all" && JOB_BOARD_IDS.has(jobBoard)) {
    query = query.eq("job_board", jobBoard);
  }
  if (fbGroupId !== "all" && fbGroupId.trim()) {
    query = query.eq("fb_group_id", fbGroupId.trim());
  }
  if (memberType !== "all" && (MEMBER_TYPES as readonly string[]).includes(memberType)) {
    query = query.eq("member_type", memberType);
  }
  if (
    approvalStatus !== "all" &&
    (APPROVAL_STATUSES as readonly string[]).includes(approvalStatus)
  ) {
    query = query.eq("fb_approval_status", approvalStatus);
  }
  if (hasEmail === "newsletter") {
    query = query.not("newsletter_email", "is", null);
  } else if (hasEmail === "employer") {
    query = query.not("employer_email", "is", null);
  } else if (hasEmail === "any") {
    query = query.or("newsletter_email.not.is.null,employer_email.not.is.null");
  }
  if (q) {
    const like = `*${q}*`;
    query = query.or(
      [
        `full_name.ilike.${like}`,
        `newsletter_email.ilike.${like}`,
        `employer_email.ilike.${like}`,
        `employer_company.ilike.${like}`,
        `employer_category.ilike.${like}`,
        `job_seeker_category.ilike.${like}`,
        `location.ilike.${like}`,
        `phone.ilike.${like}`,
        `fb_group_name.ilike.${like}`,
        `answer_1.ilike.${like}`,
        `answer_2.ilike.${like}`,
        `answer_3.ilike.${like}`,
      ].join(",")
    );
  }

  const from = (page - 1) * limit;
  const to = from + limit - 1;

  const [{ data: leads, count, error: leadsErr }, { data: summaryRows }] = await Promise.all([
    query.order(sortColumn, { ascending }).range(from, to),
    db
      .from("fb_group_leads")
      .select("job_board, member_type, newsletter_email, employer_email, fb_approval_status"),
  ]);

  if (leadsErr) {
    console.error("fb-leads list error:", leadsErr.message);
    return jsonWithCors(
      request,
      { error: `Failed to query leads: ${leadsErr.message}` },
      { status: 500 }
    );
  }

  const byBoard: Record<string, number> = {};
  for (const b of JOB_BOARDS) byBoard[b.id] = 0;

  let jobSeekers = 0;
  let employers = 0;
  let newsletterEmails = 0;
  let employerEmails = 0;
  let approved = 0;

  const rows = summaryRows ?? [];
  for (const row of rows) {
    const b = typeof row.job_board === "string" ? row.job_board : "other";
    byBoard[b] = (byBoard[b] ?? 0) + 1;
    if (row.member_type === "job_seeker" || row.member_type === "both") jobSeekers += 1;
    if (row.member_type === "employer" || row.member_type === "both") employers += 1;
    if (row.newsletter_email) newsletterEmails += 1;
    if (row.employer_email) employerEmails += 1;
    if (row.fb_approval_status === "approved") approved += 1;
  }

  return jsonWithCors(request, {
    leads: leads ?? [],
    pagination: {
      page,
      limit,
      total: count ?? 0,
      totalPages: Math.max(1, Math.ceil((count ?? 0) / limit)),
    },
    stats: {
      total: rows.length,
      jobSeekers,
      employers,
      newsletterEmails,
      employerEmails,
      approved,
      byBoard,
    },
  });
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

  const payload = body as IngestLeadPayload;
  if (!cleanText(payload?.full_name, 200)) {
    return jsonWithCors(request, { error: "full_name is required" }, { status: 400 });
  }

  const normalized = normalizeAndParseLead({
    ...payload,
    fb_group_id: cleanText(payload.fb_group_id, 180) ?? "manual-entry",
    capture_trigger: payload.capture_trigger ?? "manual_entry",
  });

  const { data, error } = await db
    .from("fb_group_leads")
    .upsert(normalized, { onConflict: "dedupe_key" })
    .select("*")
    .single();

  if (error) {
    console.error("fb-leads manual create error:", error.message);
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  return jsonWithCors(request, { lead: data }, { status: 201 });
}
