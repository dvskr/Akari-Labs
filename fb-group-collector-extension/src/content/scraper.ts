import { extractFbUserIdFromUrl } from "../shared/parser";
import type { RawQaPair, ScrapedMemberCard } from "../shared/types";

export interface GroupPageContext {
  fbGroupId: string;
  fbGroupName: string;
  fbGroupUrl: string;
}

const MEMBER_REQUESTS_URL_RX =
  /\/groups\/([^/?#]+)\/(?:member-requests|participant_requests|pending_members|requests)(?:\/|\?|$)/i;

const ACTION_CHROME_EXACT = new Set([
  "approve",
  "approve all",
  "decline",
  "decline all",
  "decline with feedback",
  "message",
  "ban",
  "block",
  "preapprove",
  "view profile",
  "see more",
  "see less",
  "more",
  "more options",
  "no answers",
  "didn't answer questions",
  "did not answer questions",
  "hasn't answered questions",
  "answered all questions",
  "answered 1 of 3 questions",
  "answered 2 of 3 questions",
  "answered 3 of 3 questions",
  "member requests",
  "sort",
  "filter",
  "clear filters",
  "agree to group rules",
  "agreed to group rules",
  "agreed to the rules",
  "hasn't agreed to the rules",
  "didn't agree to group rules",
  "rules",
  "group rules",
]);

const ACTION_CHROME_RX =
  /^(?:answered\s+\d+\s+of\s+\d+\s+questions?|approved|declined|decline\s+with|send\s+message|add\s+note|view\s+\d+\s+more|show\s+more)$/i;

const BIO_META_RX =
  /^(?:joined\s+facebook|lives\s+in|from\s+|works\s+at|worked\s+at|owner\s+at|founder\s+at|director\s+at|recruiter\s+at|studied\s+at|went\s+to|member\s+of|\d+\s+mutual\s+friend|\d+\s+other\s+group|invited\s+by|no\s+mutual\s+friends|mutual\s+friends?\s+in\s+this\s+group)/i;

const REQUESTED_TIME_RX =
  /^(?:requested\s+.+|about\s+(?:a|an|\d+)\s+(?:minute|hour|day|week|month)s?\s+ago|\d+\s*(?:m|h|d|w|min|mins|hr|hrs|day|days|wk|wks)\s*(?:ago)?|just\s+now|yesterday)$/i;

export function isMemberRequestsUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return MEMBER_REQUESTS_URL_RX.test(parsed.pathname);
  } catch {
    return MEMBER_REQUESTS_URL_RX.test(url);
  }
}

export function extractGroupContext(doc: Document, url: string): GroupPageContext | null {
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    // keep raw
  }
  const m = pathname.match(/\/groups\/([^/?#]+)/i);
  const fbGroupId = m?.[1];
  if (!fbGroupId) return null;

  const fbGroupUrl = `https://www.facebook.com/groups/${fbGroupId}`;

  // Try semantic selectors for the group's display name (never obfuscated classes)
  let fbGroupName = "";

  const safeGroupId =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(fbGroupId)
      : fbGroupId.replace(/["\\]/g, "\\$&");

  const groupLinkSelectors = [
    `a[href*="/groups/${safeGroupId}/"][role="link"]`,
    `a[href$="/groups/${safeGroupId}"][role="link"]`,
    `a[href*="/groups/${safeGroupId}"]`,
  ];
  for (const sel of groupLinkSelectors) {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>(sel));
    for (const link of links) {
      const text = normalizeSpace(link.textContent ?? "");
      if (
        text.length >= 3 &&
        text.length <= 140 &&
        !/^(?:member requests|participant requests|home|discussion|people|members|admin|overview)$/i.test(text)
      ) {
        fbGroupName = text;
        break;
      }
    }
    if (fbGroupName) break;
  }

  if (!fbGroupName) {
    const headings = Array.from(doc.querySelectorAll("h1, h2"));
    for (const h of headings) {
      const text = normalizeSpace(h.textContent ?? "");
      if (
        text.length >= 3 &&
        text.length <= 140 &&
        !/^(?:member requests|participant requests|pending requests|groups|notifications)$/i.test(text)
      ) {
        fbGroupName = text;
        break;
      }
    }
  }

  if (!fbGroupName && doc.title) {
    fbGroupName = doc.title
      .replace(/^\(\d+\)\s*/, "")
      .replace(/\s*\|\s*Facebook\s*$/i, "")
      .replace(/\s*[-–—|]\s*Member\s+requests\s*$/i, "")
      .replace(/^Member\s+requests\s*[-–—|]\s*/i, "")
      .trim();
  }

  if (!fbGroupName || /^facebook$/i.test(fbGroupName)) {
    fbGroupName = `Facebook Group ${fbGroupId}`;
  }

  return { fbGroupId, fbGroupName, fbGroupUrl };
}

function normalizeSpace(text: string): string {
  return text.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

export function getButtonLabel(el: Element): string {
  const aria = normalizeSpace(el.getAttribute("aria-label") ?? "");
  const text = normalizeSpace(el.textContent ?? "");
  return text || aria;
}

export function isSingleApproveButton(el: Element): boolean {
  const label = getButtonLabel(el).toLowerCase();
  const aria = normalizeSpace(el.getAttribute("aria-label") ?? "").toLowerCase();
  return (
    label === "approve" ||
    aria === "approve" ||
    (/^approve\s+/.test(aria) && !aria.includes("approve all"))
  );
}

export function isApproveAllButton(el: Element): boolean {
  const label = getButtonLabel(el).toLowerCase();
  const aria = normalizeSpace(el.getAttribute("aria-label") ?? "").toLowerCase();
  return label === "approve all" || aria === "approve all";
}

export function isSingleDeclineButton(el: Element): boolean {
  const label = getButtonLabel(el).toLowerCase();
  const aria = normalizeSpace(el.getAttribute("aria-label") ?? "").toLowerCase();
  return (
    label === "decline" ||
    aria === "decline" ||
    (/^decline\s+/.test(aria) && !aria.includes("decline all") && !aria.includes("feedback"))
  );
}

function isProfileAnchor(a: HTMLAnchorElement): boolean {
  const href = a.getAttribute("href") ?? "";
  if (!href || href === "#" || href.startsWith("javascript:")) return false;
  if (/\/groups\/[^/]+\/user\/\d+/i.test(href)) return true;
  if (/profile\.php\?id=\d+/i.test(href)) return true;
  if (/\/people\/[^/]+\/\d+/i.test(href)) return true;

  try {
    const u = new URL(href, "https://www.facebook.com");
    if (!/facebook\.com$/i.test(u.hostname)) return false;
    const parts = u.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (parts.length !== 1 || !parts[0]) return false;
    const blocked = new Set([
      "groups",
      "pages",
      "watch",
      "marketplace",
      "events",
      "notifications",
      "messages",
      "settings",
      "help",
      "friends",
      "bookmarks",
      "gaming",
      "memories",
      "saved",
    ]);
    return !blocked.has(parts[0].toLowerCase());
  } catch {
    return false;
  }
}

function countApproveButtons(container: Element): number {
  const controls = container.querySelectorAll('[role="button"], button');
  let count = 0;
  for (const c of controls) {
    if (isSingleApproveButton(c)) count += 1;
  }
  return count;
}

/**
 * Given an Approve or Decline button element inside a member request card,
 * walks upward to locate the tightest self-contained card container holding
 * one member request (1 profile link + at most 1 Approve button).
 */
export function findCardForButton(button: HTMLElement): HTMLElement | null {
  let curr: HTMLElement | null = button.parentElement;
  let bestCandidate: HTMLElement | null = null;
  let steps = 0;

  while (curr && curr !== document.body && steps < 18) {
    if (curr.getAttribute("role") === "main") break;
    const approveCount = countApproveButtons(curr);
    if (approveCount > 1) break;

    const anchors = Array.from(curr.querySelectorAll<HTMLAnchorElement>("a[href]"));
    const hasProfile = anchors.some((a) => isProfileAnchor(a) && normalizeSpace(a.textContent ?? "").length >= 2);
    if (hasProfile) {
      bestCandidate = curr;
      // Keep walking slightly if we're not yet at a listitem/article or if sibling block holds Q&A
      const role = curr.getAttribute("role");
      if (role === "listitem" || role === "article") {
        return curr;
      }
      // If parent still has only 1 approve button and doesn't hold a second user's profile,
      // prefer the slightly larger wrapper that includes the Q&A section below the action row
      const parent = curr.parentElement;
      if (
        parent &&
        parent !== document.body &&
        parent.getAttribute("role") !== "main" &&
        countApproveButtons(parent) <= 1
      ) {
        curr = parent;
        steps += 1;
        continue;
      }
      return bestCandidate;
    }

    curr = curr.parentElement;
    steps += 1;
  }

  return bestCandidate;
}

export function findMemberRequestCards(root: ParentNode): HTMLElement[] {
  const scope: ParentNode =
    (root instanceof Document ? root.querySelector('[role="main"]') : null) ?? root;

  const controls = Array.from(scope.querySelectorAll<HTMLElement>('[role="button"], button'));
  const approveButtons = controls.filter((el) => isSingleApproveButton(el));

  const cards: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const btn of approveButtons) {
    const card = findCardForButton(btn);
    if (card && !seen.has(card)) {
      seen.add(card);
      cards.push(card);
    }
  }

  // Fallback for read-only / test views without Approve buttons
  if (cards.length === 0) {
    const listItems = Array.from(
      scope.querySelectorAll<HTMLElement>('[role="listitem"], [role="article"]')
    );
    for (const item of listItems) {
      const hasProfile = Array.from(item.querySelectorAll<HTMLAnchorElement>("a[href]")).some(
        (a) => isProfileAnchor(a) && normalizeSpace(a.textContent ?? "").length >= 2
      );
      if (hasProfile && !seen.has(item)) {
        seen.add(item);
        cards.push(item);
      }
    }
  }

  // Filter out any ancestor card that wraps another card
  return cards.filter((c) => !cards.some((other) => other !== c && c.contains(other)));
}

function extractPrimaryProfile(card: HTMLElement): {
  fullName: string;
  profileUrl: string | null;
  fbUserId: string | null;
} | null {
  const anchors = Array.from(card.querySelectorAll<HTMLAnchorElement>("a[href]"));
  let bestAnchor: HTMLAnchorElement | null = null;

  // Prefer profile anchors with real visible name text (not empty avatar links)
  for (const a of anchors) {
    if (!isProfileAnchor(a)) continue;
    const text = normalizeSpace(a.textContent ?? "");
    if (text.length < 2 || text.length > 100) continue;
    if (REQUESTED_TIME_RX.test(text) || ACTION_CHROME_EXACT.has(text.toLowerCase())) continue;
    bestAnchor = a;
    break;
  }

  if (!bestAnchor) return null;
  const fullName = normalizeSpace(bestAnchor.textContent ?? "");
  let profileUrl: string | null = null;
  try {
    const u = new URL(bestAnchor.getAttribute("href") ?? "", "https://www.facebook.com");
    // Strip noisy Facebook tracking params while keeping `id` for profile.php
    const idParam = u.searchParams.get("id");
    u.search = idParam ? `?id=${encodeURIComponent(idParam)}` : "";
    u.hash = "";
    profileUrl = u.toString();
  } catch {
    profileUrl = bestAnchor.getAttribute("href");
  }

  return {
    fullName,
    profileUrl,
    fbUserId: extractFbUserIdFromUrl(profileUrl),
  };
}

function isInsideActionControl(node: Element, card: HTMLElement): boolean {
  let curr: Element | null = node;
  while (curr && curr !== card) {
    const role = curr.getAttribute("role");
    const tag = curr.tagName.toLowerCase();
    if (tag === "button" || role === "button") return true;
    curr = curr.parentElement;
  }
  return false;
}

function isChromeOrNoiseText(text: string, fullName: string): boolean {
  const lower = text.toLowerCase();
  if (!text || text.length < 1) return true;
  if (lower === fullName.toLowerCase()) return true;
  if (ACTION_CHROME_EXACT.has(lower)) return true;
  if (ACTION_CHROME_RX.test(text)) return true;
  if (/^[·•|—–-]+$/.test(text)) return true;
  return false;
}

function looksLikeQuestion(text: string): boolean {
  if (text.endsWith("?")) return true;
  if (text.length >= 10 && text.endsWith(":")) return true;
  if (/^(?:q\s*[1-5]|question\s*[1-5]|[1-3]\.)\s+/i.test(text)) return true;
  if (
    /^(?:are you|what is|what's|where are|which|please\s+(?:share|provide|enter|list|tell)|do you|would you|drop your|enter your|your\s+(?:email|phone|location|specialty|company))/i.test(
      text
    )
  ) {
    return true;
  }
  return false;
}

function extractLeafTextLines(container: Element, card: HTMLElement): string[] {
  const lines: string[] = [];
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  let lastBlock: Element | null = null;
  let buffer = "";

  const flush = () => {
    const cleaned = normalizeSpace(buffer);
    if (cleaned) lines.push(cleaned);
    buffer = "";
  };

  while (node) {
    const parent = node.parentElement;
    if (parent && !isInsideActionControl(parent, card)) {
      const text = node.textContent ?? "";
      if (normalizeSpace(text)) {
        // Group inline text belonging to the same block-level parent
        const block =
          parent.closest("li, p, h1, h2, h3, h4, div") ?? parent;
        if (block !== lastBlock) {
          flush();
          lastBlock = block;
        }
        buffer = buffer ? `${buffer} ${text}` : text;
      }
    }
    node = walker.nextNode();
  }
  flush();

  // Deduplicate immediate identical repeats
  return lines.filter((line, idx) => idx === 0 || line !== lines[idx - 1]);
}

function extractQaFromStructuredLists(card: HTMLElement, fullName: string): RawQaPair[] {
  const lists = Array.from(card.querySelectorAll("ul, ol"));
  for (const list of lists) {
    const items = Array.from(list.children).filter((c) => c.tagName.toLowerCase() === "li");
    if (items.length === 0) continue;

    const pairs: RawQaPair[] = [];
    for (const li of items) {
      const lines = extractLeafTextLines(li, card).filter(
        (l) => !isChromeOrNoiseText(l, fullName) && !BIO_META_RX.test(l)
      );
      if (lines.length >= 2) {
        const question = lines[0];
        const answer = lines.slice(1).join(" | ");
        pairs.push({ index: pairs.length + 1, question, answer });
      }
    }
    if (pairs.length > 0) return pairs;
  }
  return [];
}

function extractQaFromTextBlocks(
  lines: string[],
  fullName: string
): RawQaPair[] {
  const filtered = lines.filter(
    (l) =>
      !isChromeOrNoiseText(l, fullName) &&
      !BIO_META_RX.test(l) &&
      !REQUESTED_TIME_RX.test(l)
  );

  if (filtered.length < 2) return [];

  const pairs: RawQaPair[] = [];
  let i = 0;

  while (i < filtered.length) {
    const current = filtered[i];
    if (looksLikeQuestion(current) && i + 1 < filtered.length) {
      const answerParts: string[] = [];
      let j = i + 1;
      while (j < filtered.length && !looksLikeQuestion(filtered[j])) {
        answerParts.push(filtered[j]);
        j += 1;
      }
      if (answerParts.length > 0) {
        pairs.push({
          index: pairs.length + 1,
          question: current,
          answer: answerParts.join(" | "),
        });
      }
      i = j;
    } else {
      i += 1;
    }
  }

  return pairs;
}

export function parseMemberRequestCard(
  card: HTMLElement,
  ctx: GroupPageContext
): ScrapedMemberCard | null {
  const profile = extractPrimaryProfile(card);
  if (!profile) return null;

  const allLines = extractLeafTextLines(card, card);

  let fbRequestedAt: string | null = null;
  const bioParts: string[] = [];
  let hasExplicitNoAnswers = false;

  for (const line of allLines) {
    const lower = line.toLowerCase();
    if (
      lower === "no answers" ||
      lower === "didn't answer questions" ||
      lower === "did not answer questions" ||
      lower === "hasn't answered questions"
    ) {
      hasExplicitNoAnswers = true;
      continue;
    }
    if (!fbRequestedAt && REQUESTED_TIME_RX.test(line)) {
      fbRequestedAt = line;
      continue;
    }
    if (BIO_META_RX.test(line)) {
      bioParts.push(line);
    }
  }

  let rawAnswers: RawQaPair[] = [];
  if (!hasExplicitNoAnswers) {
    rawAnswers = extractQaFromStructuredLists(card, profile.fullName);
    if (rawAnswers.length === 0) {
      rawAnswers = extractQaFromTextBlocks(allLines, profile.fullName);
    }
  }

  return {
    fb_group_id: ctx.fbGroupId,
    fb_group_name: ctx.fbGroupName,
    fb_group_url: ctx.fbGroupUrl,
    fb_user_id: profile.fbUserId,
    fb_profile_url: profile.profileUrl,
    full_name: profile.fullName,
    fb_joined_text: bioParts.length > 0 ? Array.from(new Set(bioParts)).join(" · ") : null,
    fb_requested_at: fbRequestedAt,
    raw_answers: rawAnswers,
  };
}

export function scrapeAllVisibleRequests(
  doc: Document,
  url: string
): { ctx: GroupPageContext | null; cards: ScrapedMemberCard[] } {
  const ctx = extractGroupContext(doc, url);
  if (!ctx) return { ctx: null, cards: [] };

  const cardEls = findMemberRequestCards(doc);
  const cards: ScrapedMemberCard[] = [];
  const seenKeys = new Set<string>();

  for (const el of cardEls) {
    const parsed = parseMemberRequestCard(el, ctx);
    if (!parsed) continue;
    const key = `${parsed.fb_user_id || parsed.fb_profile_url || parsed.full_name}`.toLowerCase();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    cards.push(parsed);
  }

  return { ctx, cards };
}

export function collectUniqueQuestions(cards: ScrapedMemberCard[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of cards) {
    for (const qa of c.raw_answers) {
      const q = qa.question.trim();
      if (!q) continue;
      const key = q.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(q);
      }
    }
  }
  return out;
}
