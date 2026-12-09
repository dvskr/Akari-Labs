import { NextResponse } from "next/server";
import {
  authErrorResponse,
  buildCorsHeaders,
  checkFbLeadsAuth,
  escapeCsvCell,
  getServiceSupabase,
  jsonWithCors,
  optionsResponse,
} from "@/lib/fb-leads/server";
import {
  APPROVAL_STATUSES,
  JOB_BOARD_IDS,
  MEMBER_TYPES,
  type FbGroupLeadRecord,
} from "@/lib/fb-leads/types";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

function sanitizeSearchTerm(q: string): string {
  return q.replace(/[(),%*"'\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
}

export async function GET(request: Request) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) return authErrorResponse(request, auth);

  const db = getServiceSupabase();
  if (!db) {
    return jsonWithCors(request, { error: "Supabase not configured" }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const preset = (searchParams.get("preset") ?? "master").toLowerCase();
  const jobBoard = (searchParams.get("job_board") ?? "all").toLowerCase();
  const fbGroupId = searchParams.get("fb_group_id") ?? "all";
  const memberType = (searchParams.get("member_type") ?? "all").toLowerCase();
  const approvalStatus = (searchParams.get("approval_status") ?? "all").toLowerCase();
  const hasEmail = (searchParams.get("has_email") ?? "all").toLowerCase();
  const q = sanitizeSearchTerm(searchParams.get("q") ?? "");

  let query = db.from("fb_group_leads").select("*").order("captured_at", { ascending: false });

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

  if (preset === "newsletter") {
    query = query.not("newsletter_email", "is", null);
  } else if (preset === "employers") {
    query = query.in("member_type", ["employer", "both"]);
  } else if (hasEmail === "newsletter") {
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
        `location.ilike.${like}`,
        `phone.ilike.${like}`,
      ].join(",")
    );
  }

  const { data, error } = await query.limit(10000);
  if (error) {
    return jsonWithCors(request, { error: error.message }, { status: 500 });
  }

  const leads = (data ?? []) as FbGroupLeadRecord[];

  let columns: Array<{ key: keyof FbGroupLeadRecord; header: string }>;
  if (preset === "newsletter") {
    columns = [
      { key: "newsletter_email", header: "Newsletter Email" },
      { key: "full_name", header: "Full Name" },
      { key: "job_board", header: "Job Board" },
      { key: "member_type", header: "Member Type" },
      { key: "job_seeker_category", header: "Job Seeker Category" },
      { key: "location", header: "Location" },
      { key: "phone", header: "Phone" },
      { key: "fb_group_name", header: "FB Group" },
      { key: "captured_at", header: "Captured At" },
    ];
  } else if (preset === "employers") {
    columns = [
      { key: "employer_email", header: "Employer Email" },
      { key: "newsletter_email", header: "Alt / Newsletter Email" },
      { key: "employer_company", header: "Employer Company" },
      { key: "employer_category", header: "Employer Category" },
      { key: "employer_hiring_roles", header: "Hiring Roles" },
      { key: "full_name", header: "Contact Name" },
      { key: "phone", header: "Phone" },
      { key: "location", header: "Location" },
      { key: "job_board", header: "Job Board" },
      { key: "fb_group_name", header: "FB Group" },
      { key: "fb_profile_url", header: "FB Profile URL" },
      { key: "captured_at", header: "Captured At" },
    ];
  } else {
    columns = [
      { key: "job_board", header: "Job Board" },
      { key: "fb_group_name", header: "FB Group Name" },
      { key: "fb_group_id", header: "FB Group ID" },
      { key: "full_name", header: "Full Name" },
      { key: "member_type", header: "Member Type" },
      { key: "phone", header: "Phone" },
      { key: "location", header: "Location" },
      { key: "newsletter_email", header: "Newsletter Email" },
      { key: "newsletter_opt_in", header: "Newsletter Opt-In" },
      { key: "job_seeker_category", header: "Job Seeker Category" },
      { key: "job_seeker_status", header: "Job Seeker Status" },
      { key: "job_seeker_experience", header: "Job Seeker Experience" },
      { key: "employer_category", header: "Employer Category" },
      { key: "employer_email", header: "Employer Email" },
      { key: "employer_company", header: "Employer Company" },
      { key: "employer_hiring_roles", header: "Employer Hiring Roles" },
      { key: "fb_approval_status", header: "FB Approval Status" },
      { key: "capture_trigger", header: "Capture Trigger" },
      { key: "fb_profile_url", header: "FB Profile URL" },
      { key: "fb_joined_text", header: "FB Bio / Joined" },
      { key: "question_1", header: "Question 1" },
      { key: "answer_1", header: "Answer 1" },
      { key: "question_2", header: "Question 2" },
      { key: "answer_2", header: "Answer 2" },
      { key: "question_3", header: "Question 3" },
      { key: "answer_3", header: "Answer 3" },
      { key: "notes", header: "Notes" },
      { key: "captured_at", header: "Captured At" },
    ];
  }

  const lines = [
    columns.map((c) => escapeCsvCell(c.header)).join(","),
    ...leads.map((row) =>
      columns.map((c) => escapeCsvCell(row[c.key])).join(",")
    ),
  ];

  const csv = "\uFEFF" + lines.join("\r\n");
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `akari-fb-leads-${preset}-${jobBoard}-${stamp}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      ...buildCorsHeaders(request),
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
