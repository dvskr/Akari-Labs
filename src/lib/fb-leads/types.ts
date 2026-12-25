/**
 * Shared types and constants for the Akari Labs Facebook Group Leads master table
 * spanning all 7 niche healthcare job boards.
 */

export const JOB_BOARDS = [
  {
    id: "pmhnp",
    label: "PMHNP Hiring",
    shortLabel: "PMHNP",
    domain: "pmhnphiring.com",
    color: "#4BE6B4",
  },
  {
    id: "np",
    label: "NP Hiring",
    shortLabel: "NP",
    domain: "nphiring.com",
    color: "#60A5FA",
  },
  {
    id: "aba",
    label: "ABA Jobs Hub",
    shortLabel: "ABA",
    domain: "abajobshub.com",
    color: "#F59E0B",
  },
  {
    id: "crna",
    label: "CRNA Jobs Hub",
    shortLabel: "CRNA",
    domain: "crnajobshub.com",
    color: "#A78BFA",
  },
  {
    id: "pa",
    label: "PA Jobs Hub",
    shortLabel: "PA",
    domain: "pajobshub.com",
    color: "#38BDF8",
  },
  {
    id: "slp",
    label: "SLP Jobs Hub",
    shortLabel: "SLP",
    domain: "slpjobshub.com",
    color: "#FB7185",
  },
  {
    id: "therapist",
    label: "Therapist Jobs Hub",
    shortLabel: "Therapist",
    domain: "therapistjobshub.com",
    color: "#EBC77F",
  },
  {
    id: "other",
    label: "Unassigned / Other",
    shortLabel: "Other",
    domain: "akarilabs.net",
    color: "#94A3B8",
  },
] as const;

export type JobBoardId = (typeof JOB_BOARDS)[number]["id"];

export const JOB_BOARD_IDS = new Set<string>(JOB_BOARDS.map((b) => b.id));

export const MEMBER_TYPES = [
  "job_seeker",
  "employer",
  "both",
  "other",
  "unknown",
] as const;

export type MemberType = (typeof MEMBER_TYPES)[number];

export const GROUP_AUDIENCES = ["mixed", "job_seeker", "employer"] as const;
export type GroupAudience = (typeof GROUP_AUDIENCES)[number];

export const CAPTURE_TRIGGERS = [
  "approve",
  "approve_all",
  "decline",
  "manual_scan",
  "manual_entry",
] as const;
export type CaptureTrigger = (typeof CAPTURE_TRIGGERS)[number];

export const APPROVAL_STATUSES = ["pending", "approved", "declined"] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const MAPPABLE_FIELDS = [
  { id: "auto", label: "Auto-detect" },
  { id: "newsletter_email", label: "Newsletter Email" },
  { id: "phone", label: "Phone Number" },
  { id: "location", label: "Location" },
  { id: "member_type", label: "Job Seeker vs Employer" },
  { id: "job_seeker_category", label: "Job Seeker Category / Specialty" },
  { id: "job_seeker_status", label: "Job Seeker Status" },
  { id: "job_seeker_experience", label: "Job Seeker Experience / License" },
  { id: "employer_category", label: "Employer Category / Org Type" },
  { id: "employer_email", label: "Employer Email" },
  { id: "employer_company", label: "Employer Company Name" },
  { id: "employer_hiring_roles", label: "Employer Hiring Roles" },
  { id: "notes", label: "Notes" },
  { id: "ignore", label: "Ignore (keep in raw Q&A only)" },
] as const;

export type MappableFieldId = (typeof MAPPABLE_FIELDS)[number]["id"];

export interface QuestionMappingRule {
  /** Case-insensitive substring or regex pattern matched against question text. */
  questionPattern: string;
  /** Optional 1-based question index (1, 2, 3) fallback if pattern is empty. */
  questionIndex?: number;
  targetField: MappableFieldId;
}

export interface RawQaPair {
  index: number;
  question: string;
  answer: string;
}

export interface FbGroupRecord {
  id: string;
  fb_group_id: string;
  group_name: string;
  group_url: string | null;
  job_board: JobBoardId;
  group_audience: GroupAudience;
  question_mappings: QuestionMappingRule[];
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface FbGroupLeadRecord {
  id: string;
  dedupe_key: string;
  job_board: JobBoardId;
  fb_group_id: string;
  fb_group_name: string | null;
  fb_group_url: string | null;
  fb_user_id: string | null;
  fb_profile_url: string | null;
  full_name: string;
  fb_joined_text: string | null;
  fb_requested_at: string | null;
  phone: string | null;
  location: string | null;
  newsletter_email: string | null;
  newsletter_opt_in: boolean;
  member_type: MemberType;
  job_seeker_category: string | null;
  job_seeker_status: string | null;
  job_seeker_experience: string | null;
  employer_category: string | null;
  employer_email: string | null;
  employer_company: string | null;
  employer_hiring_roles: string | null;
  question_1: string | null;
  answer_1: string | null;
  question_2: string | null;
  answer_2: string | null;
  question_3: string | null;
  answer_3: string | null;
  raw_answers: RawQaPair[];
  capture_trigger: CaptureTrigger;
  fb_approval_status: ApprovalStatus;
  notes: string | null;
  tags: string[];
  captured_by: string | null;
  board_synced_at: string | null;
  captured_at: string;
  created_at: string;
  updated_at: string;
}

export interface IngestLeadPayload {
  job_board?: string;
  fb_group_id: string;
  fb_group_name?: string | null;
  fb_group_url?: string | null;
  group_audience?: string;
  fb_user_id?: string | null;
  fb_profile_url?: string | null;
  full_name: string;
  fb_joined_text?: string | null;
  fb_requested_at?: string | null;
  phone?: string | null;
  location?: string | null;
  newsletter_email?: string | null;
  newsletter_opt_in?: boolean;
  member_type?: string;
  job_seeker_category?: string | null;
  job_seeker_status?: string | null;
  job_seeker_experience?: string | null;
  employer_category?: string | null;
  employer_email?: string | null;
  employer_company?: string | null;
  employer_hiring_roles?: string | null;
  question_1?: string | null;
  answer_1?: string | null;
  question_2?: string | null;
  answer_2?: string | null;
  question_3?: string | null;
  answer_3?: string | null;
  raw_answers?: RawQaPair[];
  capture_trigger?: string;
  fb_approval_status?: string;
  notes?: string | null;
  tags?: string[];
  captured_by?: string | null;
  captured_at?: string;
}

export function getBoardMeta(id: string) {
  return JOB_BOARDS.find((b) => b.id === id) ?? JOB_BOARDS[JOB_BOARDS.length - 1];
}
