import type {
  ApprovalStatus,
  CaptureTrigger,
  FbGroupConfig,
  GroupAudience,
  JobBoardId,
  LeadPayload,
  MemberType,
  QuestionMappingRule,
  RawQaPair,
  ScrapedMemberCard,
} from "./types";

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
const PHONE_REGEX =
  /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?:\s*(?:x|ext\.?)\s*\d{1,5})?|\+\d{1,3}[\s.-]?\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{3,4}/gi;

const EMPLOYER_PATTERNS = [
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
];

const JOB_SEEKER_PATTERNS = [
  /\bjob\s*seeker\b/i,
  /\blooking\s+for\s+(?:a\s+)?(?:job|role|position|work|opportunities)\b/i,
  /\bseeking\s+(?:a\s+)?(?:job|role|position|work|opportunities)\b/i,
  /\bcandidate\b/i,
  /\bclinician\b/i,
  /\bnew\s*grad\b/i,
  /\bstudent\b/i,
  /\bopen\s+to\s+work\b/i,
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
  /\bPNP(?:-PC|-AC)?\b/i,
  /\bWHNP(?:-BC)?\b/i,
  /\bNNP(?:-BC)?\b/i,
  /\bAPRN\b/i,
  /\bCRNA\b/i,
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
];

export function extractEmails(text: string): string[] {
  const matches = text.match(EMAIL_REGEX) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const clean = m.toLowerCase().replace(/[.,;:!?)]+$/, "");
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function extractPhone(text: string): string | null {
  const matches = text.match(PHONE_REGEX) ?? [];
  for (const m of matches) {
    const digits = m.replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) return m.trim();
  }
  return null;
}

export function inferJobBoardFromGroupName(name: string): JobBoardId {
  const s = name.toLowerCase();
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

export function extractFbUserIdFromUrl(profileUrl: string | null): string | null {
  if (!profileUrl) return null;
  try {
    const u = new URL(profileUrl, "https://www.facebook.com");
    const mGroupUser = u.pathname.match(/\/groups\/[^/]+\/user\/(\d+)/i);
    if (mGroupUser?.[1]) return mGroupUser[1];
    const idParam = u.searchParams.get("id");
    if (idParam && /^\d+$/.test(idParam)) return idParam;
    const mPeople = u.pathname.match(/^\/people\/[^/]+\/(\d+)/i);
    if (mPeople?.[1]) return mPeople[1];
    const slug = u.pathname.replace(/^\/+|\/+$/g, "").split("/")[0];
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
    ]);
    if (slug && !reserved.has(slug.toLowerCase())) return slug.toLowerCase();
  } catch {
    return null;
  }
  return null;
}

function detectRole(text: string): MemberType {
  const emp = EMPLOYER_PATTERNS.some((p) => p.test(text));
  const seeker = JOB_SEEKER_PATTERNS.some((p) => p.test(text));
  if (emp && seeker) return "both";
  if (emp) return "employer";
  if (seeker) return "job_seeker";
  return "unknown";
}

function matchRule(pair: RawQaPair, rules: QuestionMappingRule[]): QuestionMappingRule | null {
  for (const rule of rules) {
    if (rule.questionPattern && rule.questionPattern.trim()) {
      const p = rule.questionPattern.trim();
      if (pair.question.toLowerCase().includes(p.toLowerCase())) return rule;
      try {
        if (new RegExp(p, "i").test(pair.question)) return rule;
      } catch {
        // treat as plain substring only
      }
    } else if (rule.questionIndex && rule.questionIndex === pair.index) {
      return rule;
    }
  }
  return null;
}

function extractLocationFromBio(bio: string | null): string | null {
  if (!bio) return null;
  const m = bio.match(/(?:Lives in|From)\s+([^|•\n]+?)(?:\s*(?:·|•|\||Works at|Studied|Joined|$))/i);
  return m?.[1]?.trim() || null;
}

function extractWorkFromBio(bio: string | null): string | null {
  if (!bio) return null;
  const m = bio.match(/(?:Works at|Owner at|Founder at|Recruiter at|Director at)\s+([^|•\n]+?)(?:\s*(?:·|•|\||Lives in|Studied|Joined|$))/i);
  return m?.[1]?.trim() || null;
}

function extractCredentials(text: string): string | null {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const rx of CREDENTIAL_PATTERNS) {
    const m = text.match(rx);
    if (m?.[0]) {
      const k = m[0].toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        found.push(m[0]);
      }
    }
  }
  return found.length > 0 ? found.join(", ") : null;
}

export function buildLeadPayload(
  card: ScrapedMemberCard,
  opts: {
    groupConfig?: FbGroupConfig | null;
    overrideBoard?: JobBoardId;
    trigger: CaptureTrigger;
    approvalStatus?: ApprovalStatus;
  }
): LeadPayload {
  const groupCfg = opts.groupConfig ?? null;
  const rules = groupCfg?.question_mappings ?? [];
  const audience: GroupAudience = groupCfg?.group_audience ?? "mixed";

  const job_board: JobBoardId =
    opts.overrideBoard && opts.overrideBoard !== "other"
      ? opts.overrideBoard
      : groupCfg?.job_board && groupCfg.job_board !== "other"
        ? groupCfg.job_board
        : inferJobBoardFromGroupName(card.fb_group_name);

  let phone: string | null = null;
  let location: string | null = null;
  let newsletter_email: string | null = null;
  let newsletter_opt_in = false;
  let member_type: MemberType = "unknown";
  let job_seeker_category: string | null = null;
  let job_seeker_status: string | null = null;
  let job_seeker_experience: string | null = null;
  let employer_category: string | null = null;
  let employer_email: string | null = null;
  let employer_company: string | null = null;
  let employer_hiring_roles: string | null = null;

  const genericEmails: string[] = [];

  // Pass 1: explicit per-group mappings
  for (const pair of card.raw_answers) {
    if (!pair.answer) continue;
    const rule = matchRule(pair, rules);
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
      case "phone":
        if (!phone) phone = extractPhone(pair.answer) ?? pair.answer.trim();
        break;
      case "location":
        if (!location) location = pair.answer.trim();
        break;
      case "member_type": {
        const r = detectRole(pair.answer);
        if (r !== "unknown" && member_type === "unknown") member_type = r;
        break;
      }
      case "job_seeker_category":
        if (!job_seeker_category) job_seeker_category = pair.answer.trim();
        break;
      case "job_seeker_status":
        if (!job_seeker_status) job_seeker_status = pair.answer.trim();
        break;
      case "job_seeker_experience":
        if (!job_seeker_experience) job_seeker_experience = pair.answer.trim();
        break;
      case "employer_category":
        if (!employer_category) employer_category = pair.answer.trim();
        break;
      case "employer_company":
        if (!employer_company) employer_company = pair.answer.trim();
        break;
      case "employer_hiring_roles":
        if (!employer_hiring_roles) employer_hiring_roles = pair.answer.trim();
        break;
    }
  }

  // Pass 2: smart heuristics across Q&A
  for (const pair of card.raw_answers) {
    const q = pair.question.toLowerCase();
    const a = pair.answer;
    if (!a) continue;

    if (
      member_type === "unknown" &&
      /job\s*seeker|employer|hiring|recruiter|are you|which best describes|your role|what brings you/i.test(q)
    ) {
      const r = detectRole(a);
      if (r !== "unknown") member_type = r;
    }

    const emails = extractEmails(a);
    if (emails.length > 0) {
      const isEmpEmail = /employer|work\s*email|company\s*email|business\s*email|recruiter|hiring/i.test(q);
      const isNewsletter = /newsletter|alert|digest|subscribe|weekly|updates|job\s*list|salary/i.test(q);
      if (isEmpEmail && !employer_email) {
        employer_email = emails[0];
        if (isNewsletter && !newsletter_email) {
          newsletter_email = emails[0];
          newsletter_opt_in = true;
        }
      } else if (isNewsletter && !newsletter_email) {
        newsletter_email = emails[0];
        newsletter_opt_in = true;
      } else {
        genericEmails.push(...emails);
      }
    }

    if (!phone) {
      const found = extractPhone(a);
      if (found) phone = found;
      else if (/\bphone\b|\bcell\b|\bmobile\b|\bsms\b/i.test(q) && /\d{7,}/.test(a)) {
        phone = a.trim();
      }
    }

    if (
      !location &&
      /\blocation\b|\bstate\b|\bcity\b|\bwhere\s+are\s+you\b|\blicensed\s+in\b|\bregion\b|\bzip\b/i.test(q)
    ) {
      const cleaned = a.replace(EMAIL_REGEX, "").replace(PHONE_REGEX, "").replace(/^[\s,;|-]+|[\s,;|-]+$/g, "").trim();
      if (cleaned && cleaned.length <= 160) location = cleaned;
    }

    if (
      !employer_company &&
      /\bcompany\b|\borganization\b|\bpractice\s*name\b|\bclinic\s*name\b|\bagency\s*name\b|\bemployer\s*name\b|\bhospital\b/i.test(
        q
      )
    ) {
      const cleaned = a.replace(EMAIL_REGEX, "").replace(PHONE_REGEX, "").trim();
      if (cleaned) employer_company = cleaned;
    }

    if (
      !employer_category &&
      /(?:employer|organization|hiring|recruiter|company)\s*(?:category|type)|agency\s+or\s+direct/i.test(q)
    ) {
      employer_category = a.trim();
    }

    if (
      !employer_hiring_roles &&
      /what\s+roles|hiring\s+for|positions\s+(?:are\s+you|open)|looking\s+to\s+hire/i.test(q)
    ) {
      employer_hiring_roles = a.trim();
    }

    if (
      !job_seeker_category &&
      /\bspecialt|\bcredential|\bdiscipline|\bjob\s*seeker\s*categor|\bprofession|\bsetting|\bcertification|\blicense\s*type/i.test(
        q
      )
    ) {
      job_seeker_category = a.trim();
    }

    if (
      !job_seeker_status &&
      /actively\s+looking|job\s+search\s+status|when\s+are\s+you\s+looking|timeline|graduation/i.test(q)
    ) {
      job_seeker_status = a.trim();
    }
  }

  if (member_type === "unknown") {
    const combined = detectRole(card.raw_answers.map((r) => r.answer).join(" "));
    if (combined !== "unknown") member_type = combined;
    else if (employer_company || employer_email || employer_category) member_type = "employer";
    else if (audience === "employer") member_type = "employer";
    else if (audience === "job_seeker") member_type = "job_seeker";
  }

  if (genericEmails.length > 0) {
    if (member_type === "employer") {
      if (!employer_email) employer_email = genericEmails[0];
      if (!newsletter_email) {
        newsletter_email = genericEmails[1] ?? genericEmails[0];
        newsletter_opt_in = true;
      }
    } else if (member_type === "both") {
      if (!newsletter_email) {
        newsletter_email = genericEmails[0];
        newsletter_opt_in = true;
      }
      if (!employer_email) employer_email = genericEmails[1] ?? genericEmails[0];
    } else if (!newsletter_email) {
      newsletter_email = genericEmails[0];
      newsletter_opt_in = true;
    }
  }

  if (!job_seeker_category && (member_type === "job_seeker" || member_type === "both" || member_type === "unknown")) {
    job_seeker_category = extractCredentials(
      `${card.raw_answers.map((r) => r.answer).join(" ")} ${card.fb_joined_text ?? ""}`
    );
  }

  if (!location) location = extractLocationFromBio(card.fb_joined_text);
  if (!employer_company && (member_type === "employer" || member_type === "both")) {
    employer_company = extractWorkFromBio(card.fb_joined_text);
  }

  const fb_user_id = card.fb_user_id ?? extractFbUserIdFromUrl(card.fb_profile_url);
  const userAnchor = fb_user_id || card.fb_profile_url || card.full_name;
  const dedupe_key = `${card.fb_group_id.trim().toLowerCase()}:${userAnchor.trim().toLowerCase()}`;

  const fb_approval_status: ApprovalStatus =
    opts.approvalStatus ??
    (opts.trigger === "approve" || opts.trigger === "approve_all"
      ? "approved"
      : opts.trigger === "decline"
        ? "declined"
        : "pending");

  const q1 = card.raw_answers[0];
  const q2 = card.raw_answers[1];
  const q3 = card.raw_answers[2];

  return {
    dedupe_key,
    job_board,
    fb_group_id: card.fb_group_id,
    fb_group_name: card.fb_group_name,
    fb_group_url: card.fb_group_url,
    group_audience: audience,
    fb_user_id,
    fb_profile_url: card.fb_profile_url,
    full_name: card.full_name,
    fb_joined_text: card.fb_joined_text,
    fb_requested_at: card.fb_requested_at,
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
    raw_answers: card.raw_answers,
    capture_trigger: opts.trigger,
    fb_approval_status,
    captured_at: new Date().toISOString(),
  };
}
