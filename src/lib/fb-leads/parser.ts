import type {
  ApprovalStatus,
  CaptureTrigger,
  GroupAudience,
  IngestLeadPayload,
  JobBoardId,
  MemberType,
  QuestionMappingRule,
  RawQaPair,
} from "./types";
import {
  APPROVAL_STATUSES,
  CAPTURE_TRIGGERS,
  GROUP_AUDIENCES,
  JOB_BOARD_IDS,
  MAPPABLE_FIELDS,
  MEMBER_TYPES,
} from "./types";

const VALID_TARGET_FIELDS = new Set<string>(MAPPABLE_FIELDS.map((f) => f.id));

export function sanitizeQuestionMappings(input: unknown): QuestionMappingRule[] {
  if (!Array.isArray(input)) return [];
  const out: QuestionMappingRule[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const targetField = typeof rec.targetField === "string" ? rec.targetField : "";
    if (!VALID_TARGET_FIELDS.has(targetField)) continue;
    const questionPattern =
      typeof rec.questionPattern === "string" ? rec.questionPattern.trim().slice(0, 200) : "";
    const questionIndex =
      typeof rec.questionIndex === "number" && rec.questionIndex >= 1 && rec.questionIndex <= 10
        ? Math.floor(rec.questionIndex)
        : undefined;
    if (!questionPattern && !questionIndex) continue;
    out.push({
      questionPattern,
      ...(questionIndex ? { questionIndex } : {}),
      targetField: targetField as QuestionMappingRule["targetField"],
    });
  }
  return out;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
const PHONE_REGEX =
  /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:\s*(?:x|ext\.?)\s*\d{1,5})?|\+\d{1,3}[\s.-]?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/gi;

const EMPLOYER_ROLE_PATTERNS = [
  /\bemployer\b/i,
  /\brecruiter\b/i,
  /\brecruiting\b/i,
  /\bstaffing\b/i,
  /\bhiring\b/i,
  /\btalent\s+acquisition\b/i,
  /\bhr\b/i,
  /\bhuman\s+resources\b/i,
  /\bpractice\s+owner\b/i,
  /\bclinic\s+owner\b/i,
  /\bpost(?:ing)?\s+jobs?\b/i,
  /\bagency\b/i,
  /\bheadhunter\b/i,
];

const JOB_SEEKER_ROLE_PATTERNS = [
  /\bjob\s*seeker\b/i,
  /\blooking\s+for\s+(?:a\s+)?(?:job|role|position|work|opportunities)\b/i,
  /\bseeking\s+(?:a\s+)?(?:job|role|position|work|opportunities)\b/i,
  /\bcandidate\b/i,
  /\bclinician\b/i,
  /\bnew\s*grad\b/i,
  /\bstudent\b/i,
  /\bopen\s+to\s+work\b/i,
  /\bexploring\s+(?:roles|opportunities|jobs)\b/i,
  /\b(?:pmhnp|fnp|agnp|agacnp|pnp|whnp|nnp|aprn|crna|bcba|bcaba|rbt|slp|slpa|cf-slp|pa-c|lcsw|lmft|lpc|lmhc|lcpc|psyd)\b/i,
  /\bnurse\s+practitioner\b/i,
  /\bphysician\s+assistant\b/i,
  /\bspeech[\s-]+language\b/i,
  /\bbehavior\s+analyst\b/i,
  /\btherapist\b/i,
];

const CREDENTIAL_PATTERNS = [
  /\bPMHNP(?:-BC)?\b/i,
  /\bFNP(?:-BC|-C)?\b/i,
  /\bAGNP(?:-C|-BC)?\b/i,
  /\bAGACNP(?:-BC)?\b/i,
  /\bAGPCNP(?:-BC)?\b/i,
  /\bACNP(?:-BC)?\b/i,
  /\bPNP(?:-PC|-AC)?\b/i,
  /\bWHNP(?:-BC)?\b/i,
  /\bNNP(?:-BC)?\b/i,
  /\bAPRN\b/i,
  /\bCRNA\b/i,
  /\bCNM\b/i,
  /\bCNS\b/i,
  /\bDNP\b/i,
  /\bPA-C\b/i,
  /\bBCBA(?:-D)?\b/i,
  /\bBCaBA\b/i,
  /\bRBT\b/i,
  /\bCCC-SLP\b/i,
  /\bCF-SLP\b/i,
  /\bSLPA\b/i,
  /\bSLP\b/i,
  /\bLCSW\b/i,
  /\bLMSW\b/i,
  /\bLMFT\b/i,
  /\bLPC(?:-A|-S)?\b/i,
  /\bLMHC\b/i,
  /\bLCPC\b/i,
  /\bPsyD\b/i,
  /\bNew\s+Grad\b/i,
  /\bTelehealth\b/i,
  /\bLocum\s*Tenens\b/i,
];

export function cleanText(value: unknown, maxLen = 2000): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export function extractEmails(text: string): string[] {
  const matches = text.match(EMAIL_REGEX) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const lower = m.toLowerCase().replace(/[.,;:!?)]+$/, "");
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(lower);
    }
  }
  return out;
}

export function extractPhone(text: string): string | null {
  const matches = text.match(PHONE_REGEX) ?? [];
  for (const raw of matches) {
    const digits = raw.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) {
      return raw.trim();
    }
  }
  return null;
}

export function inferJobBoardFromText(text: string | null | undefined): JobBoardId {
  if (!text) return "other";
  const s = text.toLowerCase();
  if (/\bpmhnp\b|psych(?:iatric)?\s*(?:mental\s+health\s*)?np\b|psych\s*nurse\s*practitioner/i.test(s)) {
    return "pmhnp";
  }
  if (/\bcrna\b|nurse\s+anesthetist/i.test(s)) return "crna";
  if (/\baba\b|\bbcba\b|\brbt\b|applied\s+behavior|behavior\s+analyst/i.test(s)) return "aba";
  if (/\bslp\b|\bslpa\b|speech[\s-]+language|speech\s+patholog/i.test(s)) return "slp";
  if (/\bphysician\s+assistant\b|\bpa-c\b|\bpa\s+(?:jobs|hiring|careers|network|group)\b/i.test(s)) return "pa";
  if (/\btherapist\b|\blcsw\b|\blmft\b|\blpc\b|\blmhc\b|mental\s+health\s+counsel/i.test(s)) return "therapist";
  if (/\bnurse\s+practitioner\b|\bnp\s+(?:jobs|hiring|careers|network|group)\b|\bfnp\b|\baprn\b/i.test(s)) {
    return "np";
  }
  return "other";
}

export function normalizeJobBoard(value: unknown, fallbackGroupName?: string | null): JobBoardId {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (JOB_BOARD_IDS.has(lower) && lower !== "other") {
      return lower as JobBoardId;
    }
  }
  const inferred = inferJobBoardFromText(fallbackGroupName);
  if (inferred !== "other") return inferred;
  if (typeof value === "string" && JOB_BOARD_IDS.has(value.trim().toLowerCase())) {
    return value.trim().toLowerCase() as JobBoardId;
  }
  return "other";
}

export function normalizeGroupAudience(value: unknown): GroupAudience {
  if (typeof value === "string" && (GROUP_AUDIENCES as readonly string[]).includes(value)) {
    return value as GroupAudience;
  }
  return "mixed";
}

export function normalizeMemberType(value: unknown): MemberType {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if ((MEMBER_TYPES as readonly string[]).includes(lower)) {
      return lower as MemberType;
    }
    if (lower.includes("both")) return "both";
    if (lower.includes("employ") || lower.includes("recruit") || lower.includes("hiring")) return "employer";
    if (lower.includes("seek") || lower.includes("candid") || lower.includes("clinician")) return "job_seeker";
  }
  return "unknown";
}

export function normalizeCaptureTrigger(value: unknown): CaptureTrigger {
  if (typeof value === "string" && (CAPTURE_TRIGGERS as readonly string[]).includes(value)) {
    return value as CaptureTrigger;
  }
  return "manual_scan";
}

export function normalizeApprovalStatus(value: unknown, trigger?: CaptureTrigger): ApprovalStatus {
  if (typeof value === "string" && (APPROVAL_STATUSES as readonly string[]).includes(value)) {
    return value as ApprovalStatus;
  }
  if (trigger === "approve" || trigger === "approve_all") return "approved";
  if (trigger === "decline") return "declined";
  return "pending";
}

export function extractFbUserIdFromUrl(profileUrl: string | null | undefined): string | null {
  if (!profileUrl) return null;
  try {
    const url = new URL(profileUrl, "https://www.facebook.com");
    const groupUser = url.pathname.match(/\/groups\/[^/]+\/user\/(\d+)/i);
    if (groupUser?.[1]) return groupUser[1];
    const idParam = url.searchParams.get("id");
    if (idParam && /^\d+$/.test(idParam)) return idParam;
    const directUser = url.pathname.match(/^\/people\/[^/]+\/(\d+)/i);
    if (directUser?.[1]) return directUser[1];
    const vanity = url.pathname.replace(/^\/+|\/+$/g, "").split("/")[0];
    const reserved = new Set([
      "groups",
      "pages",
      "profile.php",
      "watch",
      "marketplace",
      "events",
      "notifications",
      "messages",
      "settings",
      "help",
      "photo",
      "posts",
    ]);
    if (vanity && !reserved.has(vanity.toLowerCase())) {
      return vanity.toLowerCase();
    }
  } catch {
    return null;
  }
  return null;
}

export function buildDedupeKey(input: {
  fb_group_id: string;
  fb_user_id?: string | null;
  fb_profile_url?: string | null;
  full_name: string;
}): string {
  const groupKey = input.fb_group_id.trim().toLowerCase();
  const userAnchor =
    cleanText(input.fb_user_id, 120) ||
    extractFbUserIdFromUrl(input.fb_profile_url) ||
    cleanText(input.fb_profile_url, 300) ||
    input.full_name.trim();
  return `${groupKey}:${userAnchor.toLowerCase().replace(/\s+/g, " ")}`;
}

function detectRoleFromText(text: string): MemberType {
  const isEmp = EMPLOYER_ROLE_PATTERNS.some((p) => p.test(text));
  const isSeeker = JOB_SEEKER_ROLE_PATTERNS.some((p) => p.test(text));
  if (isEmp && isSeeker) return "both";
  if (isEmp) return "employer";
  if (isSeeker) return "job_seeker";
  return "unknown";
}

function extractLocationFromBio(bio: string | null): string | null {
  if (!bio) return null;
  const livesMatch = bio.match(/(?:Lives in|From)\s+([^|•\n]+?)(?:\s*(?:·|•|\||Works at|Studied|Joined|$))/i);
  if (livesMatch?.[1]) {
    const loc = livesMatch[1].trim();
    if (loc.length >= 2 && loc.length <= 120) return loc;
  }
  return null;
}

function extractWorkplaceFromBio(bio: string | null): string | null {
  if (!bio) return null;
  const workMatch = bio.match(/(?:Works at|Owner at|Founder at|Recruiter at|Director at)\s+([^|•\n]+?)(?:\s*(?:·|•|\||Lives in|Studied|Joined|$))/i);
  if (workMatch?.[1]) {
    const org = workMatch[1].trim();
    if (org.length >= 2 && org.length <= 160) return org;
  }
  return null;
}

function extractCredentialsFromText(text: string): string | null {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const rx of CREDENTIAL_PATTERNS) {
    const m = text.match(rx);
    if (m?.[0]) {
      const normalized = m[0].trim();
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        found.push(normalized);
      }
    }
  }
  return found.length > 0 ? found.join(", ") : null;
}

function matchMappingRule(
  pair: RawQaPair,
  mappings: QuestionMappingRule[]
): QuestionMappingRule | null {
  for (const rule of mappings) {
    if (rule.questionPattern && rule.questionPattern.trim()) {
      const pattern = rule.questionPattern.trim();
      if (pair.question.toLowerCase().includes(pattern.toLowerCase())) {
        return rule;
      }
      try {
        if (new RegExp(pattern, "i").test(pair.question)) {
          return rule;
        }
      } catch {
        // invalid regex string treated as plain substring only
      }
    } else if (rule.questionIndex && rule.questionIndex === pair.index) {
      return rule;
    }
  }
  return null;
}

export interface NormalizedLeadForUpsert {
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
  captured_at: string;
}

/**
 * Normalizes and auto-parses a raw lead submission (from the Chrome extension
 * or manual entry), applying per-group question mappings first and intelligent
 * heuristics second so structured master-table columns are always populated.
 */
export function normalizeAndParseLead(
  input: IngestLeadPayload,
  options?: {
    groupJobBoard?: JobBoardId;
    groupAudience?: GroupAudience;
    questionMappings?: QuestionMappingRule[];
  }
): NormalizedLeadForUpsert {
  const fb_group_id = cleanText(input.fb_group_id, 180) ?? "unknown-group";
  const fb_group_name = cleanText(input.fb_group_name, 250);
  const fb_group_url =
    cleanText(input.fb_group_url, 500) ??
    (fb_group_id !== "unknown-group"
      ? `https://www.facebook.com/groups/${encodeURIComponent(fb_group_id)}`
      : null);

  const full_name = cleanText(input.full_name, 200) ?? "Unknown Member";
  const fb_profile_url = cleanText(input.fb_profile_url, 500);
  const fb_user_id =
    cleanText(input.fb_user_id, 120) ?? extractFbUserIdFromUrl(fb_profile_url);
  const fb_joined_text = cleanText(input.fb_joined_text, 1000);
  const fb_requested_at = cleanText(input.fb_requested_at, 120);

  // Consolidate raw_answers from array or Q1..Q3 fields
  const raw_answers: RawQaPair[] = [];
  if (Array.isArray(input.raw_answers) && input.raw_answers.length > 0) {
    input.raw_answers.forEach((item, idx) => {
      if (!item || typeof item !== "object") return;
      const question = cleanText(item.question, 500) ?? "";
      const answer = cleanText(item.answer, 2000) ?? "";
      if (question || answer) {
        raw_answers.push({
          index: typeof item.index === "number" ? item.index : idx + 1,
          question,
          answer,
        });
      }
    });
  } else {
    const triples: Array<[string | null | undefined, string | null | undefined]> = [
      [input.question_1, input.answer_1],
      [input.question_2, input.answer_2],
      [input.question_3, input.answer_3],
    ];
    triples.forEach(([q, a], idx) => {
      const cq = cleanText(q, 500) ?? "";
      const ca = cleanText(a, 2000) ?? "";
      if (cq || ca) {
        raw_answers.push({ index: idx + 1, question: cq, answer: ca });
      }
    });
  }

  let phone = cleanText(input.phone, 60);
  let location = cleanText(input.location, 200);
  let newsletter_email = cleanText(input.newsletter_email, 254)?.toLowerCase() ?? null;
  let newsletter_opt_in = Boolean(input.newsletter_opt_in || newsletter_email);
  let member_type = normalizeMemberType(input.member_type);
  let job_seeker_category = cleanText(input.job_seeker_category, 200);
  let job_seeker_status = cleanText(input.job_seeker_status, 200);
  let job_seeker_experience = cleanText(input.job_seeker_experience, 200);
  let employer_category = cleanText(input.employer_category, 200);
  let employer_email = cleanText(input.employer_email, 254)?.toLowerCase() ?? null;
  let employer_company = cleanText(input.employer_company, 200);
  let employer_hiring_roles = cleanText(input.employer_hiring_roles, 300);
  let notes = cleanText(input.notes, 2000);

  const mappings = options?.questionMappings ?? [];
  const genericEmails: string[] = [];

  // Pass 1: Apply explicit per-group question mappings
  for (const pair of raw_answers) {
    if (!pair.answer) continue;
    const rule = matchMappingRule(pair, mappings);
    if (!rule || rule.targetField === "auto" || rule.targetField === "ignore") continue;

    switch (rule.targetField) {
      case "newsletter_email": {
        const emails = extractEmails(pair.answer);
        if (emails[0] && !newsletter_email) {
          newsletter_email = emails[0];
          newsletter_opt_in = true;
        }
        break;
      }
      case "employer_email": {
        const emails = extractEmails(pair.answer);
        if (emails[0] && !employer_email) employer_email = emails[0];
        break;
      }
      case "phone": {
        const found = extractPhone(pair.answer) ?? cleanText(pair.answer, 60);
        if (found && !phone) phone = found;
        break;
      }
      case "location": {
        if (!location) location = cleanText(pair.answer, 200);
        break;
      }
      case "member_type": {
        const detected = detectRoleFromText(pair.answer);
        if (detected !== "unknown" && member_type === "unknown") {
          member_type = detected;
        }
        break;
      }
      case "job_seeker_category": {
        if (!job_seeker_category) job_seeker_category = cleanText(pair.answer, 200);
        break;
      }
      case "job_seeker_status": {
        if (!job_seeker_status) job_seeker_status = cleanText(pair.answer, 200);
        break;
      }
      case "job_seeker_experience": {
        if (!job_seeker_experience) job_seeker_experience = cleanText(pair.answer, 200);
        break;
      }
      case "employer_category": {
        if (!employer_category) employer_category = cleanText(pair.answer, 200);
        break;
      }
      case "employer_company": {
        if (!employer_company) employer_company = cleanText(pair.answer, 200);
        break;
      }
      case "employer_hiring_roles": {
        if (!employer_hiring_roles) employer_hiring_roles = cleanText(pair.answer, 300);
        break;
      }
      case "notes": {
        notes = notes ? `${notes}\n${pair.answer}` : cleanText(pair.answer, 2000);
        break;
      }
    }
  }

  // Pass 2: Smart heuristics across all Q&A pairs for any still-unfilled fields
  for (const pair of raw_answers) {
    const q = pair.question.toLowerCase();
    const a = pair.answer;
    if (!a) continue;

    // Role classification from role-oriented questions or strong answer signals
    if (member_type === "unknown") {
      if (
        /job\s*seeker|employer|hiring|recruiter|are you|which best describes|your role|what brings you/i.test(
          q
        )
      ) {
        const detected = detectRoleFromText(a);
        if (detected !== "unknown") member_type = detected;
      }
    }

    // Emails
    const emails = extractEmails(a);
    if (emails.length > 0) {
      const asksEmployerEmail = /employer|work\s*email|company\s*email|business\s*email|recruiter|hiring/i.test(q);
      const asksNewsletter = /newsletter|alert|digest|subscribe|weekly|updates|job\s*list|salary/i.test(q);
      if (asksEmployerEmail && !employer_email) {
        employer_email = emails[0];
        if (asksNewsletter && !newsletter_email) {
          newsletter_email = emails[0];
          newsletter_opt_in = true;
        }
      } else if (asksNewsletter && !newsletter_email) {
        newsletter_email = emails[0];
        newsletter_opt_in = true;
      } else {
        genericEmails.push(...emails);
      }
    }

    // Phone
    if (!phone) {
      const foundPhone = extractPhone(a);
      if (foundPhone) {
        phone = foundPhone;
      } else if (/\bphone\b|\bcell\b|\bmobile\b|\bsms\b|\btext\s+number\b/i.test(q) && /\d{7,}/.test(a)) {
        phone = cleanText(a, 60);
      }
    }

    // Location
    if (
      !location &&
      /\blocation\b|\bstate\b|\bcity\b|\bwhere\s+are\s+you\b|\blicensed\s+in\b|\bregion\b|\bzip\b/i.test(q)
    ) {
      // Strip embedded emails/phones if user crammed everything into one box
      const stripped = a
        .replace(EMAIL_REGEX, "")
        .replace(PHONE_REGEX, "")
        .replace(/^[\s,;|-]+|[\s,;|-]+$/g, "")
        .trim();
      if (stripped && stripped.length <= 160) {
        location = stripped;
      }
    }

    // Employer company
    if (
      !employer_company &&
      /\bcompany\b|\borganization\b|\bpractice\s*name\b|\bclinic\s*name\b|\bagency\s*name\b|\bemployer\s*name\b|\bhospital\b/i.test(
        q
      )
    ) {
      const stripped = a.replace(EMAIL_REGEX, "").replace(PHONE_REGEX, "").trim();
      if (stripped) employer_company = stripped.slice(0, 200);
    }

    // Employer category
    if (
      !employer_category &&
      /(?:employer|organization|hiring|recruiter|company)\s*(?:category|type)|agency\s+or\s+direct|staffing\s+or/i.test(q)
    ) {
      employer_category = cleanText(a, 200);
    }

    // Employer hiring roles
    if (
      !employer_hiring_roles &&
      /what\s+roles|hiring\s+for|positions\s+(?:are\s+you|open)|looking\s+to\s+hire/i.test(q)
    ) {
      employer_hiring_roles = cleanText(a, 300);
    }

    // Job seeker category / specialty / credential
    if (
      !job_seeker_category &&
      /\bspecialt|\bcredential|\bdiscipline|\bjob\s*seeker\s*categor|\bprofession|\bsetting|\bcertification|\blicense\s*type/i.test(
        q
      )
    ) {
      job_seeker_category = cleanText(a, 200);
    }

    // Job seeker status
    if (
      !job_seeker_status &&
      /actively\s+looking|job\s+search\s+status|when\s+are\s+you\s+looking|timeline|graduation/i.test(q)
    ) {
      job_seeker_status = cleanText(a, 200);
    }
  }

  // Secondary role inference across combined answers if still unknown
  if (member_type === "unknown") {
    const allAnswerText = raw_answers.map((r) => r.answer).join(" ");
    const combinedRole = detectRoleFromText(allAnswerText);
    if (combinedRole !== "unknown") {
      member_type = combinedRole;
    } else if (employer_company || employer_email || employer_category || employer_hiring_roles) {
      member_type = "employer";
    } else {
      const audience = options?.groupAudience ?? normalizeGroupAudience(input.group_audience);
      if (audience === "employer") member_type = "employer";
      else if (audience === "job_seeker") member_type = "job_seeker";
    }
  }

  // Route generic emails using resolved member_type
  if (genericEmails.length > 0) {
    if (member_type === "employer") {
      if (!employer_email) employer_email = genericEmails[0];
      if (!newsletter_email && genericEmails[1]) {
        newsletter_email = genericEmails[1];
        newsletter_opt_in = true;
      } else if (!newsletter_email) {
        // Also allow employers who dropped an email to be tracked cleanly
        newsletter_email = genericEmails[0];
        newsletter_opt_in = true;
      }
    } else if (member_type === "both") {
      if (!newsletter_email) {
        newsletter_email = genericEmails[0];
        newsletter_opt_in = true;
      }
      if (!employer_email) employer_email = genericEmails[1] ?? genericEmails[0];
    } else {
      if (!newsletter_email) {
        newsletter_email = genericEmails[0];
        newsletter_opt_in = true;
      }
    }
  }

  // Fallback credential/category extraction for job seekers
  if (!job_seeker_category && (member_type === "job_seeker" || member_type === "both" || member_type === "unknown")) {
    const allText = `${raw_answers.map((r) => r.answer).join(" ")} ${fb_joined_text ?? ""}`;
    const creds = extractCredentialsFromText(allText);
    if (creds) job_seeker_category = creds;
  }

  // Fallback location & company from Facebook member card bio
  if (!location) {
    location = extractLocationFromBio(fb_joined_text);
  }
  if (!employer_company && (member_type === "employer" || member_type === "both")) {
    employer_company = extractWorkplaceFromBio(fb_joined_text);
  }

  // Resolve job_board (explicit non-other > registered group board > inferred from group name/answers)
  const resolvedBoard: JobBoardId =
    input.job_board && JOB_BOARD_IDS.has(input.job_board.toLowerCase()) && input.job_board.toLowerCase() !== "other"
      ? (input.job_board.toLowerCase() as JobBoardId)
      : options?.groupJobBoard && options.groupJobBoard !== "other"
        ? options.groupJobBoard
        : normalizeJobBoard(
            input.job_board,
            `${fb_group_name ?? ""} ${job_seeker_category ?? ""}`
          );

  const capture_trigger = normalizeCaptureTrigger(input.capture_trigger);
  const fb_approval_status = normalizeApprovalStatus(input.fb_approval_status, capture_trigger);

  const tags = Array.isArray(input.tags)
    ? Array.from(
        new Set(
          input.tags
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20)
        )
      )
    : [];

  const q1 = raw_answers[0];
  const q2 = raw_answers[1];
  const q3 = raw_answers[2];

  const dedupe_key = buildDedupeKey({
    fb_group_id,
    fb_user_id,
    fb_profile_url,
    full_name,
  });

  const captured_at =
    input.captured_at && !Number.isNaN(Date.parse(input.captured_at))
      ? new Date(input.captured_at).toISOString()
      : new Date().toISOString();

  return {
    dedupe_key,
    job_board: resolvedBoard,
    fb_group_id,
    fb_group_name,
    fb_group_url,
    fb_user_id,
    fb_profile_url,
    full_name,
    fb_joined_text,
    fb_requested_at,
    phone,
    location,
    newsletter_email,
    newsletter_opt_in,
    member_type,
    job_seeker_category,
    job_seeker_status,
    job_seeker_experience,
    employer_category,
    employer_email,
    employer_company,
    employer_hiring_roles,
    question_1: q1?.question || null,
    answer_1: q1?.answer || null,
    question_2: q2?.question || null,
    answer_2: q2?.answer || null,
    question_3: q3?.question || null,
    answer_3: q3?.answer || null,
    raw_answers,
    capture_trigger,
    fb_approval_status,
    notes,
    tags,
    captured_by: cleanText(input.captured_by, 120),
    captured_at,
  };
}
