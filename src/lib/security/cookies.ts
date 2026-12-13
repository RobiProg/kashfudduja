import "server-only";

import type { NextResponse } from "next/server";
import type { AuthSecurityEnv } from "@/lib/env/server";

export const PRODUCTION_SESSION_COOKIE_NAME = "__Host-kwoms_session";
export const PRODUCTION_CSRF_COOKIE_NAME = "__Host-kwoms_csrf";

// Local HTTP localhost fallback ONLY when APP_ENV === "development" and origin is HTTP localhost,
// because browsers reject `__Host-` + `Secure` cookies over non-HTTPS localhost.
const DEV_HTTP_SESSION_COOKIE_NAME = "kwoms_dev_session";
const DEV_HTTP_CSRF_COOKIE_NAME = "kwoms_dev_csrf";

export interface CookieSecurityConfig {
  sessionCookieName: string;
  csrfCookieName: string;
  secure: boolean;
}

export function resolveCookieSecurityConfig(env: AuthSecurityEnv): CookieSecurityConfig {
  const appUrl = new URL(env.appOrigin);
  const isLocalHttpDev =
    env.appEnv === "development" &&
    appUrl.protocol === "http:" &&
    (appUrl.hostname === "localhost" || appUrl.hostname === "127.0.0.1");

  if (isLocalHttpDev) {
    return {
      sessionCookieName: DEV_HTTP_SESSION_COOKIE_NAME,
      csrfCookieName: DEV_HTTP_CSRF_COOKIE_NAME,
      secure: false,
    };
  }

  return {
    sessionCookieName: PRODUCTION_SESSION_COOKIE_NAME,
    csrfCookieName: PRODUCTION_CSRF_COOKIE_NAME,
    secure: true,
  };
}

/**
 * Sets the host-only HttpOnly session cookie (POL-09, TECH-03).
 * Never sets a `Domain` attribute so preview and production origins remain strictly isolated.
 */
export function setSessionCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date,
  config: CookieSecurityConfig,
): void {
  response.cookies.set({
    name: config.sessionCookieName,
    value: rawToken,
    httpOnly: true,
    secure: config.secure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Sets the session-bound signed CSRF double-submit cookie (TECH-03).
 */
export function setCsrfCookie(
  response: NextResponse,
  signedCsrfToken: string,
  expiresAt: Date,
  config: CookieSecurityConfig,
): void {
  response.cookies.set({
    name: config.csrfCookieName,
    value: signedCsrfToken,
    httpOnly: false,
    secure: config.secure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Clears both session and CSRF cookies on logout or revocation.
 */
export function clearAuthCookies(response: NextResponse, config: CookieSecurityConfig): void {
  const expiredDate = new Date(0);
  response.cookies.set({
    name: config.sessionCookieName,
    value: "",
    httpOnly: true,
    secure: config.secure,
    sameSite: "lax",
    path: "/",
    expires: expiredDate,
    maxAge: 0,
  });
  response.cookies.set({
    name: config.csrfCookieName,
    value: "",
    httpOnly: false,
    secure: config.secure,
    sameSite: "lax",
    path: "/",
    expires: expiredDate,
    maxAge: 0,
  });
}
