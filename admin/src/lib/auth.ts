/**
 * Wallet-signature authentication and 8-hour HMAC-signed httpOnly session
 * cookies for the Genuary 2027 admin console.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getPkhfromPk, verifySignature } from "@taquito/utils";
import { cookies } from "next/headers";
import { getJurors, kvDel, kvGet, kvSet } from "./genuary-store";

export type SessionRole = "admin" | "juror";

export interface AdminSession {
    readonly address: string;
    readonly role: SessionRole;
    readonly exp: number;
}

export const SESSION_COOKIE_NAME = "aleatory_admin_session";
export const SESSION_TTL_SEC = 8 * 60 * 60; // 8 hours
const NONCE_TTL_SEC = 10 * 60; // 10 minutes
const EPHEMERAL_FALLBACK_SECRET = randomBytes(32).toString("hex");

function sessionSecret(): string {
    return process.env.ADMIN_SESSION_SECRET?.trim() || EPHEMERAL_FALLBACK_SECRET;
}

export function encodeMichelineMessage(message: string): string {
    const bytes = new TextEncoder().encode(message);
    const lenHex = bytes.length.toString(16).padStart(8, "0");
    let bodyHex = "";
    for (const b of bytes) {
        bodyHex += b.toString(16).padStart(2, "0");
    }
    return `0501${lenHex}${bodyHex}`;
}

export function signInMessage(nonce: string): string {
    return `Sign in to Aleatory admin: ${nonce}`;
}

export async function issueAuthNonce(): Promise<{ nonce: string; message: string }> {
    const nonce = randomBytes(16).toString("hex");
    await kvSet(`genuary27:nonce:${nonce}`, { issuedAt: Date.now() }, NONCE_TTL_SEC);
    return { nonce, message: signInMessage(nonce) };
}

export async function consumeAuthNonce(nonce: string): Promise<boolean> {
    if (!/^[a-f0-9]{32}$/i.test(nonce)) return false;
    const key = `genuary27:nonce:${nonce}`;
    const existing = await kvGet(key);
    if (!existing) return false;
    await kvDel(key);
    return true;
}

export function verifyWalletSignedMessage(input: {
    address: string;
    publicKey: string;
    signature: string;
    message: string;
}): boolean {
    try {
        const derivedPkh = getPkhfromPk(input.publicKey);
        if (derivedPkh !== input.address) return false;
        const payloadHex = encodeMichelineMessage(input.message);
        return verifySignature(payloadHex, input.publicKey, input.signature);
    } catch {
        return false;
    }
}

export async function resolveRoleForAddress(address: string): Promise<SessionRole | null> {
    const adminAddr = process.env.ALEATORY_ADMIN_ADDRESS?.trim();
    if (adminAddr && address === adminAddr) {
        return "admin";
    }
    const jurors = await getJurors();
    if (jurors.includes(address)) {
        return "juror";
    }
    return null;
}

export function signSessionToken(session: AdminSession): string {
    const payload = Buffer.from(JSON.stringify(session), "utf8").toString("base64url");
    const mac = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
    return `${payload}.${mac}`;
}

export function verifySessionToken(token: string | undefined | null): AdminSession | null {
    if (!token) return null;
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [payload, providedMac] = parts;
    const expectedMac = createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
    const a = Buffer.from(providedMac, "utf8");
    const b = Buffer.from(expectedMac, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    try {
        const parsed = JSON.parse(
            Buffer.from(payload, "base64url").toString("utf8"),
        ) as AdminSession;
        if (
            typeof parsed.address !== "string" ||
            (parsed.role !== "admin" && parsed.role !== "juror") ||
            typeof parsed.exp !== "number" ||
            Date.now() > parsed.exp
        ) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export async function getSessionFromCookies(): Promise<AdminSession | null> {
    const store = await cookies();
    const raw = store.get(SESSION_COOKIE_NAME)?.value;
    return verifySessionToken(raw);
}

export function sessionCookieOptions() {
    return {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict" as const,
        path: "/",
        maxAge: SESSION_TTL_SEC,
    };
}
