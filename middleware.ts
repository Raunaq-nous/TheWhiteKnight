import { NextRequest, NextResponse } from "next/server";
import { verifySession, COOKIE_NAME } from "./lib/session";

const PUBLIC_PATHS = ["/welcome", "/login", "/register", "/onboard", "/admin/setup", "/api/auth/login", "/api/auth/register", "/api/auth/logout", "/api/admin/setup"];

// Pictures and icons the sign-in and first-visit pages need. Nothing here is personal.
const PUBLIC_FILES = /^\/(wall\/[\w-]+\.webp|mark\.svg|manifest\.json|icon-(192|512)\.png)$/;

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Allow public paths
  if (PUBLIC_PATHS.some(p => pathname.startsWith(p))) return NextResponse.next();

  // Allow static files and Next.js internals
  if (pathname.startsWith("/_next") || pathname.startsWith("/favicon") || PUBLIC_FILES.test(pathname) || pathname === "/api/health") {
    return NextResponse.next();
  }

  const token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    // Someone new lands on the front page. Someone who followed a link inside goes to sign in.
    return NextResponse.redirect(new URL(pathname === "/" ? "/welcome" : "/login", req.url));
  }

  const session = await verifySession(token);
  if (!session) {
    const res = NextResponse.redirect(new URL("/login", req.url));
    res.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
    return res;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
