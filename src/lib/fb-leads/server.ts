import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const ADMIN_COOKIE_NAME = "akari_fb_leads_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

let cachedClient: SupabaseClient | null = null;

/**
 * Returns a server-side Supabase client with service-role credentials.
 * Falls back to null if env vars are missing so routes fail cleanly with 503.
 */
export function getServiceSupabase(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !serviceKey) return null;
  cachedClient = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

export function getAdminSecret(): string {
  return (process.env.FB_LEADS_ADMIN_SECRET ?? "").trim();
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(secret: string): string {
  const issuedAt = Date.now().toString(36);
  const nonce = crypto.randomBytes(12).toString("hex");
  const payload = `${issuedAt}.${nonce}`;
  const sig = crypto
    .createHmac("sha256", secret)
    .update(`akari-fb-leads:${payload}`)
    .digest("hex");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [issuedAtStr, nonce, sig] = parts;
  if (!issuedAtStr || !nonce || !sig) return false;
  const issuedAt = Number.parseInt(issuedAtStr, 36);
  if (Number.isNaN(issuedAt) || Date.now() - issuedAt > SESSION_TTL_MS) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`akari-fb-leads:${issuedAtStr}.${nonce}`)
    .digest("hex");
  return timingSafeEquals(sig, expected);
}

function readCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export interface AuthCheckResult {
  authorized: boolean;
  reason?: "unconfigured" | "unauthorized";
}

/**
 * Authorizes either:
 *  - Chrome extension / API calls with `Authorization: Bearer <FB_LEADS_ADMIN_SECRET>` or `X-Api-Key`
 *  - Browser admin UI calls with signed HttpOnly session cookie
 */
export function checkFbLeadsAuth(request: Request): AuthCheckResult {
  const secret = getAdminSecret();
  if (!secret) {
    return { authorized: false, reason: "unconfigured" };
  }

  const authHeader = request.headers.get("authorization") ?? "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token && timingSafeEquals(token, secret)) {
      return { authorized: true };
    }
  }

  const apiKey = request.headers.get("x-api-key")?.trim();
  if (apiKey && timingSafeEquals(apiKey, secret)) {
    return { authorized: true };
  }

  const cookieToken = readCookie(request.headers.get("cookie"), ADMIN_COOKIE_NAME);
  if (cookieToken && verifySessionToken(cookieToken, secret)) {
    return { authorized: true };
  }

  return { authorized: false, reason: "unauthorized" };
}

export function verifyRawSecret(candidate: string): boolean {
  const secret = getAdminSecret();
  if (!secret || !candidate) return false;
  return timingSafeEquals(candidate.trim(), secret);
}

export function buildCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  const isAllowed =
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin === "https://akarilabs.net" ||
    origin === "https://www.akarilabs.net" ||
    // the old domain, until it expires
    origin === "https://akarilabs.io" ||
    origin === "https://www.akarilabs.io";

  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Api-Key",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (isAllowed) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
  }
  return headers;
}

export function jsonWithCors(
  request: Request,
  body: unknown,
  init?: { status?: number; headers?: Record<string, string> }
): NextResponse {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: {
      ...buildCorsHeaders(request),
      ...(init?.headers ?? {}),
    },
  });
}

export function optionsResponse(request: Request): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  });
}

export function authErrorResponse(
  request: Request,
  auth: AuthCheckResult
): NextResponse {
  if (auth.reason === "unconfigured") {
    return jsonWithCors(
      request,
      {
        error:
          "Server is missing FB_LEADS_ADMIN_SECRET. Set it in .env.local and Vercel environment variables.",
      },
      { status: 503 }
    );
  }
  return jsonWithCors(request, { error: "Unauthorized" }, { status: 401 });
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  // Mitigate spreadsheet formula injection when opened in Excel
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
