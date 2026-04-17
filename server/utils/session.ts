import { eq } from "drizzle-orm";
import type { Db } from "~/server/db/client.ts";
import { sessions, type Session, type User } from "~/server/db/schema.ts";
import { SESSION_DURATION_MS, SESSION_REFRESH_THRESHOLD_MS } from "./constants.ts";

export function generateSessionToken(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString("hex");
}

export function hashSessionToken(token: string): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(token);
  return hasher.digest("hex");
}

export type SessionValidation =
  | { session: Session; user: User; refreshed: boolean }
  | { session: null; user: null; refreshed: false };

export async function createSession(db: Db, userId: string): Promise<{ token: string; session: Session }> {
  const token = generateSessionToken();
  const id = hashSessionToken(token);
  const now = new Date();
  const [session] = await db
    .insert(sessions)
    .values({
      id,
      userId,
      expiresAt: new Date(now.getTime() + SESSION_DURATION_MS),
      createdAt: now,
    })
    .returning();
  return { token, session };
}

export async function validateSessionToken(db: Db, token: string): Promise<SessionValidation> {
  const id = hashSessionToken(token);
  const row = await db.query.sessions.findFirst({
    where: eq(sessions.id, id),
    with: { user: true },
  });
  if (!row) return { session: null, user: null, refreshed: false };

  const now = Date.now();
  if (row.expiresAt.getTime() <= now) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return { session: null, user: null, refreshed: false };
  }

  let expiresAt = row.expiresAt;
  let refreshed = false;
  if (row.expiresAt.getTime() - now < SESSION_REFRESH_THRESHOLD_MS) {
    expiresAt = new Date(now + SESSION_DURATION_MS);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, id));
    refreshed = true;
  }

  const { user, ...sessionCols } = row;
  return { session: { ...sessionCols, expiresAt }, user, refreshed };
}

export async function invalidateSession(db: Db, token: string): Promise<void> {
  const id = hashSessionToken(token);
  await db.delete(sessions).where(eq(sessions.id, id));
}

export async function invalidateAllUserSessions(db: Db, userId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.userId, userId));
}
