import {
  ADMIN_COOKIE_NAME,
  checkFbLeadsAuth,
  getAdminSecret,
  jsonWithCors,
  optionsResponse,
  signSessionToken,
  verifyRawSecret,
} from "@/lib/fb-leads/server";

export async function OPTIONS(request: Request) {
  return optionsResponse(request);
}

export async function GET(request: Request) {
  const auth = checkFbLeadsAuth(request);
  if (!auth.authorized) {
    return jsonWithCors(
      request,
      {
        authenticated: false,
        configured: auth.reason !== "unconfigured",
      },
      { status: auth.reason === "unconfigured" ? 503 : 401 }
    );
  }
  return jsonWithCors(request, { authenticated: true, configured: true });
}

export async function POST(request: Request) {
  const secret = getAdminSecret();
  if (!secret) {
    return jsonWithCors(
      request,
      {
        error:
          "Server is missing FB_LEADS_ADMIN_SECRET. Set it in .env.local and Vercel environment variables.",
      },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonWithCors(request, { error: "Invalid JSON payload" }, { status: 400 });
  }

  const candidate =
    typeof body === "object" && body !== null && typeof (body as Record<string, unknown>).secret === "string"
      ? (body as Record<string, string>).secret
      : "";

  if (!verifyRawSecret(candidate)) {
    return jsonWithCors(request, { error: "Invalid admin secret" }, { status: 401 });
  }

  const token = signSessionToken(secret);
  const res = jsonWithCors(request, { authenticated: true });
  res.cookies.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 14 * 24 * 60 * 60,
  });
  return res;
}

export async function DELETE(request: Request) {
  const res = jsonWithCors(request, { authenticated: false });
  res.cookies.set(ADMIN_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return res;
}
