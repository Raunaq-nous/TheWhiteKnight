// Server-only. Sessions are rows in the app's own SQLite database
// (lib/server/auth.ts); the cookie holds a random token, not the identity.
import { cookies } from "next/headers";
import { validateSession, type AuthSession } from "./server/auth";

export const COOKIE_NAME = "careeros_session";

export type SessionPayload = AuthSession;

/** The signed-in user for a session token, or null. */
export async function verifySession(token: string): Promise<SessionPayload | null> {
  return validateSession(token);
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  return validateSession(cookieStore.get(COOKIE_NAME)?.value);
}
