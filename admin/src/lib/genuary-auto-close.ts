/**
 * Shared credential for the scheduled day close. The Netlify scheduled
 * function and the auto-close route run in the same site, so both derive the
 * same key from `ADMIN_SESSION_SECRET` (required in production) and no new
 * environment variable is needed.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const AUTO_CLOSE_HEADER = "x-genuary-auto-close";

export function autoCloseKey(
    secret: string | undefined = process.env.ADMIN_SESSION_SECRET,
): string | null {
    const s = secret?.trim();
    if (!s) return null;
    return createHmac("sha256", s).update("genuary-auto-close").digest("hex");
}

export function isAutoCloseAuthorized(presented: string | null, secret?: string): boolean {
    const expected = autoCloseKey(secret);
    if (!expected || !presented) return false;
    const a = Buffer.from(presented);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
}
