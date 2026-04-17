import { describe, expect, test } from "bun:test";
import { hashPassword, verifyPassword } from "./password.ts";

describe("hashPassword / verifyPassword", () => {
  test("returns a non-empty hash distinct from the plaintext", async () => {
    const hash = await hashPassword("hunter2");
    expect(hash.length).toBeGreaterThan(0);
    expect(hash).not.toBe("hunter2");
  });

  test("verifies a matching password", async () => {
    const hash = await hashPassword("hunter2");
    expect(await verifyPassword(hash, "hunter2")).toBe(true);
  });

  test("rejects a non-matching password", async () => {
    const hash = await hashPassword("hunter2");
    expect(await verifyPassword(hash, "wrong")).toBe(false);
  });

  test("produces different hashes for the same plaintext (random salt)", async () => {
    const a = await hashPassword("hunter2");
    const b = await hashPassword("hunter2");
    expect(a).not.toBe(b);
    expect(await verifyPassword(a, "hunter2")).toBe(true);
    expect(await verifyPassword(b, "hunter2")).toBe(true);
  });
});
