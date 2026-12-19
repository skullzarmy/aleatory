/**
 * Wallet-signature authentication and 8-hour HMAC-signed httpOnly session
 * cookies for the Genuary 2027 admin console.
 *
 * All signed messages follow the standard prefix:
 *   "Tezos Signed Message: aleatory.art {ISO timestamp} {purpose}"
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getPkhfromPk, verifySignature } from "@taquito/utils";
import { cookies } from "next/headers";
import {
    getJurors,
    kvDel,
    kvGet,
    kvSet,
    requiresPersistentStore,
    type GenuaryAwardId,
    type StoredBallot,
} from "./genuary-store";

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

/**
 * Enforces `ADMIN_SESSION_SECRET` in production and deploy-preview runtimes.
 */
export function assertAdminSessionSecret(): void {
    if (!requiresPersistentStore()) return;
    const secret = process.env.ADMIN_SESSION_SECRET?.trim();
    if (!secret) {
        throw new Error(
            "ADMIN_SESSION_SECRET is required in production and deploy-preview environments.",
        );
    }
}

function sessionSecret(): string {
    assertAdminSessionSecret();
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

export function formatSignedMessage(isoTimestamp: string, purpose: string): string {
    return `Tezos Signed Message: aleatory.art ${isoTimestamp} ${purpose}`;
}

export function signInMessage(isoTimestamp: string, nonce: string): string {
    return formatSignedMessage(isoTimestamp, `admin sign-in ${nonce}`);
}

export function sha256Hex(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
}

export function ballotSignedMessage(
    isoTimestamp: string,
    award: GenuaryAwardId,
    ballotJson: string,
): string {
    return formatSignedMessage(isoTimestamp, `Genuary ballot ${award} ${sha256Hex(ballotJson)}`);
}

export async function issueAuthNonce(): Promise<{
    nonce: string;
    issuedAt: string;
    message: string;
}> {
    const nonce = randomBytes(16).toString("hex");
    const issuedAt = new Date().toISOString();
    await kvSet(`genuary27:nonce:${nonce}`, { issuedAt }, NONCE_TTL_SEC);
    return { nonce, issuedAt, message: signInMessage(issuedAt, nonce) };
}

export async function consumeAuthNonce(nonce: string): Promise<{ issuedAt: string } | null> {
    if (!/^[a-f0-9]{32}$/i.test(nonce)) return null;
    const key = `genuary27:nonce:${nonce}`;
    const existing = (await kvGet(key)) as { issuedAt?: unknown } | null;
    if (!existing || typeof existing.issuedAt !== "string") return null;
    await kvDel(key);
    return { issuedAt: existing.issuedAt };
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

/**
 * Re-verifies a stored ballot's signature by rebuilding the exact signed
 * message from its `signedAt`, `award`, and `sha256(ballotJson)`.
 */
export function verifyStoredBallotSignature(
    award: GenuaryAwardId,
    juror: string,
    ballot: StoredBallot,
): boolean {
    if (!ballot.publicKey || !ballot.ballotJson || !ballot.signature || !ballot.signedAt) {
        return false;
    }
    try {
        const parsed = JSON.parse(ballot.ballotJson) as Record<string, unknown>;
        if (
            parsed.award !== award ||
            parsed.juror !== juror ||
            parsed.signedAt !== ballot.signedAt ||
            JSON.stringify(parsed.ranking) !== JSON.stringify(ballot.ranking) ||
            JSON.stringify(parsed.conflicts) !== JSON.stringify(ballot.conflicts)
        ) {
            return false;
        }
    } catch {
        return false;
    }
    const expectedMessage = ballotSignedMessage(ballot.signedAt, award, ballot.ballotJson);
    if (ballot.signedMessage && ballot.signedMessage !== expectedMessage) {
        return false;
    }
    return verifyWalletSignedMessage({
        address: juror,
        publicKey: ballot.publicKey,
        signature: ballot.signature,
        message: expectedMessage,
    });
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

/**
 * Verifies the session cookie and re-checks the wallet's live role against
 * `ALEATORY_ADMIN_ADDRESS` and the current `genuary27:jurors` set so removing
 * a juror revokes their session on the very next request.
 */
export async function getSessionFromCookies(): Promise<AdminSession | null> {
    const store = await cookies();
    const raw = store.get(SESSION_COOKIE_NAME)?.value;
    const parsed = verifySessionToken(raw);
    if (!parsed) return null;
    const liveRole = await resolveRoleForAddress(parsed.address);
    if (!liveRole) return null;
    return { address: parsed.address, role: liveRole, exp: parsed.exp };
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
