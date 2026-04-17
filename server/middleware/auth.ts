import { defineMiddleware } from "nitro";
import { useNitroApp } from "nitro/app";
import { deleteCookie, getCookie, setCookie } from "nitro/h3";
import type { Session, User } from "~/server/db/schema.ts";
import { SESSION_COOKIE_NAME } from "~/server/utils/constants.ts";
import { validateSessionToken } from "~/server/utils/session.ts";

declare module "h3" {
  interface H3EventContext {
    user: User | null;
    session: Session | null;
  }
}

export default defineMiddleware(async (event) => {
  const token = getCookie(event, SESSION_COOKIE_NAME);

  if (!token) {
    event.context.user = null;
    event.context.session = null;
    return;
  }

  const { session, user, refreshed } = await validateSessionToken(useNitroApp().db, token);

  if (!session) {
    deleteCookie(event, SESSION_COOKIE_NAME, { path: "/" });
    event.context.user = null;
    event.context.session = null;
    return;
  }

  event.context.user = user;
  event.context.session = session;

  if (refreshed) {
    setCookie(event, SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: !import.meta.dev,
      expires: session.expiresAt,
    });
  }
});
