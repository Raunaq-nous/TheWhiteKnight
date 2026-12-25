import { NextRequest, NextResponse } from "next/server";
// Next 16 runs this on the Node.js runtime, so it can check the session
// against the app's own SQLite database.
import { verifySession, COOKIE_NAME } from "./lib/session";

const PUBLIC_PATHS = ["/welcome", "/reset", "/api/auth/reset", "/api/waitlist", "/api/billing", "/login", "/register", "/onboard", "/admin/setup", "/api/auth/login", "/api/auth/register", "/api/auth/logout", "/api/admin/setup"];

// "Am I logged in?" checks — always run through to their route handler, even with
// no session, so the client gets a real JSON response instead of a redirect.
const AUTH_STATUS_PATHS = ["/api/auth/me"];

// The plans and the pages every seller must show. Whole names only: /contact is public, /contacts is not.
const OPEN_PAGES = new Set(["/plans", "/terms", "/privacy", "/refunds", "/contact"]);

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow public paths and auth-status checks straight through to their route handlers.
  if (PUBLIC_PATHS.some(p => pathname.startsWith(p)) || AUTH_STATUS_PATHS.some(p => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  if (OPEN_PAGES.has(pathname.replace(/\/$/, ""))) return NextResponse.next();

  // The scheduler has no login: these routes check CRON_SECRET themselves.
  if (pathname.startsWith("/api/cron/")) return NextResponse.next();

  // The browser extension has no login cookie: these routes check its own code.
  if (pathname.startsWith("/api/extension/")) return NextResponse.next();

  // Allow static files and Next.js internals
  if (pathname.startsWith("/_next") || pathname.startsWith("/favicon") || pathname === "/api/health") {
    return NextResponse.next();
  }

  // The pictures and icons of the login and invite pages. Fixed names only: nothing personal lives there.
  if (/^\/wall\/[a-z0-9-]+\.webp$/.test(pathname) || /^\/pieces\/(pawn|knight|bishop|rook|queen|king|stone|long)\.webp$/.test(pathname) || pathname === "/mark.svg" || pathname === "/manifest.json" || /^\/icon-\d+\.png$/.test(pathname)) return NextResponse.next();

  // API routes must never redirect: a redirect gets silently followed by fetch()
  // and lands on the (HTML) /login page, which the client then tries to JSON.parse.
  const isApi = pathname.startsWith("/api");

  const token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Someone new lands on the front page. Someone who followed a link inside goes to sign in.
    return NextResponse.redirect(new URL(pathname === "/" ? "/welcome" : "/login", req.url));
  }

  const session = await verifySession(token);
  if (!session) {
    if (isApi) {
      const res = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
      return res;
    }
    const res = NextResponse.redirect(new URL("/login", req.url));
    res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
