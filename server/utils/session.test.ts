import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import type { Db } from "~/server/db/client.ts";
import * as schema from "~/server/db/schema.ts";
import { sessions, users } from "~/server/db/schema.ts";
import { SESSION_DURATION_MS, SESSION_REFRESH_THRESHOLD_MS } from "./constants.ts";
import {
  createSession,
  generateSessionToken,
  hashSessionToken,
  invalidateAllUserSessions,
  invalidateSession,
  validateSessionToken,
} from "./session.ts";

function freshDb(): Db {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: "./server/db/migrations" });
  return db;
}

async function insertUser(db: Db, id = "user_1", email = "a@example.com") {
  await db.insert(users).values({ id, email, passwordHash: "x" });
  return id;
}

let db: Db;
beforeEach(() => {
  db = freshDb();
});

describe("generateSessionToken / hashSessionToken", () => {
  test("generates a 40-char hex token", () => {
    const token = generateSessionToken();
    expect(token).toMatch(/^[0-9a-f]{40}$/);
  });

  test("generates unique tokens", () => {
    const a = generateSessionToken();
    const b = generateSessionToken();
    expect(a).not.toBe(b);
  });

  test("hash is stable and 64 hex chars (sha256)", () => {
    const token = "abc";
    const first = hashSessionToken(token);
    const second = hashSessionToken(token);
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  test("hash differs from the plaintext token", () => {
    const token = generateSessionToken();
    expect(hashSessionToken(token)).not.toBe(token);
  });
});

describe("createSession", () => {
  test("stores the hashed token as the row id and returns the plaintext token", async () => {
    const userId = await insertUser(db);
    const { token, session } = await createSession(db, userId);

    expect(token).toMatch(/^[0-9a-f]{40}$/);
    expect(session.id).toBe(hashSessionToken(token));
    expect(session.userId).toBe(userId);

    const row = await db.query.sessions.findFirst({ where: eq(sessions.id, session.id) });
    expect(row).toBeDefined();
    expect(row!.id).not.toBe(token);
  });

  test("sets expires_at ~30 days from now", async () => {
    const userId = await insertUser(db);
    const { session } = await createSession(db, userId);
    const expected = Date.now() + SESSION_DURATION_MS;
    const delta = Math.abs(session.expiresAt.getTime() - expected);
    expect(delta).toBeLessThan(5_000);
  });
});

describe("validateSessionToken", () => {
  test("returns session + user for a fresh token", async () => {
    const userId = await insertUser(db);
    const { token } = await createSession(db, userId);

    const result = await validateSessionToken(db, token);
    expect(result.session).not.toBeNull();
    expect(result.user).not.toBeNull();
    expect(result.user!.id).toBe(userId);
  });

  test("returns null/null for an unknown token", async () => {
    const result = await validateSessionToken(db, generateSessionToken());
    expect(result.session).toBeNull();
    expect(result.user).toBeNull();
  });

  test("deletes and returns null when the session has expired", async () => {
    const userId = await insertUser(db);
    const { token } = await createSession(db, userId);
    const id = hashSessionToken(token);

    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(sessions.id, id));

    const result = await validateSessionToken(db, token);
    expect(result.session).toBeNull();
    expect(result.user).toBeNull();

    const row = await db.query.sessions.findFirst({ where: eq(sessions.id, id) });
    expect(row).toBeUndefined();
  });

  test("refreshes expires_at when within the refresh threshold", async () => {
    const userId = await insertUser(db);
    const { token } = await createSession(db, userId);
    const id = hashSessionToken(token);

    const inRefreshWindow = new Date(Date.now() + SESSION_REFRESH_THRESHOLD_MS - 60_000);
    await db.update(sessions).set({ expiresAt: inRefreshWindow }).where(eq(sessions.id, id));

    const result = await validateSessionToken(db, token);
    expect(result.session).not.toBeNull();
    expect(result.refreshed).toBe(true);

    const expected = Date.now() + SESSION_DURATION_MS;
    const delta = Math.abs(result.session!.expiresAt.getTime() - expected);
    expect(delta).toBeLessThan(5_000);
  });

  test("does not refresh when well outside the refresh threshold", async () => {
    const userId = await insertUser(db);
    const { token, session } = await createSession(db, userId);
    const originalExpiry = session.expiresAt.getTime();

    const result = await validateSessionToken(db, token);
    expect(result.session).not.toBeNull();
    expect(result.refreshed).toBe(false);
    expect(result.session!.expiresAt.getTime()).toBe(originalExpiry);
  });
});

describe("invalidateSession / invalidateAllUserSessions", () => {
  test("invalidateSession removes the row so subsequent validation returns null", async () => {
    const userId = await insertUser(db);
    const { token } = await createSession(db, userId);

    await invalidateSession(db, token);

    const result = await validateSessionToken(db, token);
    expect(result.session).toBeNull();
    expect(result.user).toBeNull();
  });

  test("invalidateAllUserSessions removes every session for the user", async () => {
    const userId = await insertUser(db);
    const a = await createSession(db, userId);
    const b = await createSession(db, userId);

    await invalidateAllUserSessions(db, userId);

    expect((await validateSessionToken(db, a.token)).session).toBeNull();
    expect((await validateSessionToken(db, b.token)).session).toBeNull();
  });
});

describe("cascade delete integration", () => {
  test("deleting a user cascades to their sessions", async () => {
    const userId = await insertUser(db);
    const { token } = await createSession(db, userId);

    await db.delete(users).where(eq(users.id, userId));

    const result = await validateSessionToken(db, token);
    expect(result.session).toBeNull();
    expect(result.user).toBeNull();
  });
});
