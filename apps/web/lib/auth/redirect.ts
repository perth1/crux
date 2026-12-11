/** Where to land after sign-in when no (valid) `next` is given. */
export const DEFAULT_AFTER_LOGIN = "/dashboard";

/** Routes that never need a session (checked by proxy.ts). Prefix match on path segments. */
export const PUBLIC_PATHS = ["/login", "/auth"] as const;

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Sanitizes a user-supplied `next` redirect target to prevent open redirects.
 * Only same-origin paths are allowed; auth routes fall back to the default to avoid loops.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return DEFAULT_AFTER_LOGIN;
  }
  const base = "http://crux.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  if (url.origin !== base || isPublicPath(url.pathname)) return DEFAULT_AFTER_LOGIN;
  return `${url.pathname}${url.search}${url.hash}`;
}
