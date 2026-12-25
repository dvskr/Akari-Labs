export const JOB_BOARDS = [
  { id: "pmhnp", label: "PMHNP Hiring", shortLabel: "PMHNP", domain: "pmhnphiring.com", color: "#4BE6B4" },
  { id: "np", label: "NP Hiring", shortLabel: "NP", domain: "nphiring.com", color: "#60A5FA" },
  { id: "aba", label: "ABA Jobs Hub", shortLabel: "ABA", domain: "abajobshub.com", color: "#F59E0B" },
  { id: "crna", label: "CRNA Jobs Hub", shortLabel: "CRNA", domain: "crnajobshub.com", color: "#A78BFA" },
  { id: "pa", label: "PA Jobs Hub", shortLabel: "PA", domain: "pajobshub.com", color: "#38BDF8" },
  { id: "slp", label: "SLP Jobs Hub", shortLabel: "SLP", domain: "slpjobshub.com", color: "#FB7185" },
  { id: "therapist", label: "Therapist Jobs Hub", shortLabel: "Therapist", domain: "therapistjobshub.com", color: "#EBC77F" },
  { id: "other", label: "Unassigned / Other", shortLabel: "Other", domain: "akarilabs.net", color: "#94A3B8" },
] as const;

export type JobBoardId = (typeof JOB_BOARDS)[number]["id"];
export type GroupAudience = "mixed" | "job_seeker" | "employer";
export type MemberType = "job_seeker" | "employer" | "both" | "other" | "unknown";
export type CaptureTrigger = "approve" | "approve_all" | "decline" | "manual_scan" | "manual_entry";
export type ApprovalStatus = "pending" | "approved" | "declined";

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
  { id: "ignore", label: "Ignore (raw Q&A only)" },
] as const;

export type MappableFieldId = (typeof MAPPABLE_FIELDS)[number]["id"];

export interface QuestionMappingRule {
  questionPattern: string;
  questionIndex?: number;
  targetField: MappableFieldId;
}

export interface RawQaPair {
  index: number;
  question: string;
  answer: string;
}

export interface FbGroupConfig {
  id?: string;
  fb_group_id: string;
  group_name: string;
  group_url?: string | null;
  job_board: JobBoardId;
  group_audience: GroupAudience;
  question_mappings: QuestionMappingRule[];
  lead_count?: number;
}

export interface ScrapedMemberCard {
  fb_group_id: string;
  fb_group_name: string;
  fb_group_url: string;
  fb_user_id: string | null;
  fb_profile_url: string | null;
  full_name: string;
  fb_joined_text: string | null;
  fb_requested_at: string | null;
  raw_answers: RawQaPair[];
}

export interface LeadPayload {
  dedupe_key: string;
  job_board: JobBoardId;
  fb_group_id: string;
  fb_group_name: string;
  fb_group_url: string;
  group_audience: GroupAudience;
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
  captured_at: string;
}

export interface ExtensionSettings {
  apiBaseUrl: string;
  apiSecret: string;
  autoCaptureOnApprove: boolean;
  autoCaptureOnApproveAll: boolean;
  captureOnDecline: boolean;
  showFloatingBar: boolean;
}

export const DEFAULT_SETTINGS: ExtensionSettings = {
  apiBaseUrl: "https://akarilabs.net",
  apiSecret: "",
  autoCaptureOnApprove: true,
  autoCaptureOnApproveAll: true,
  captureOnDecline: false,
  showFloatingBar: true,
};

export interface SyncStatusSummary {
  pendingCount: number;
  syncedTotal: number;
  syncedToday: number;
  lastSyncAt: string | null;
  lastError: string | null;
}

export type RuntimeMessage =
  | { type: "CAPTURE_LEADS"; leads: LeadPayload[] }
  | { type: "FLUSH_QUEUE" }
  | { type: "SYNC_GROUPS" }
  | { type: "SAVE_GROUP_CONFIG"; group: FbGroupConfig }
  | { type: "TEST_CONNECTION"; apiBaseUrl?: string; apiSecret?: string }
  | { type: "GET_STATUS" }
  | { type: "TRIGGER_PAGE_SCAN" }
  | { type: "GET_PAGE_CONTEXT" };

export function getBoardMeta(id: string) {
  return JOB_BOARDS.find((b) => b.id === id) ?? JOB_BOARDS[JOB_BOARDS.length - 1];
}
