import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import {
    SESSION_COOKIE_NAME,
    SESSION_TTL_SEC,
    consumeAuthNonce,
    resolveRoleForAddress,
    sessionCookieOptions,
    signInMessage,
    signSessionToken,
    verifyWalletSignedMessage,
} from "@/lib/auth";
import { appendAuditLog } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        let body: { address?: unknown; publicKey?: unknown; signature?: unknown; nonce?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
        }

        const address = typeof body.address === "string" ? body.address.trim() : "";
        const publicKey = typeof body.publicKey === "string" ? body.publicKey.trim() : "";
        const signature = typeof body.signature === "string" ? body.signature.trim() : "";
        const nonce = typeof body.nonce === "string" ? body.nonce.trim() : "";

        if (!address || !publicKey || !signature || !nonce) {
            return NextResponse.json(
                { error: "address, publicKey, signature, and nonce are required." },
                { status: 400 },
            );
        }

        const nonceRecord = await consumeAuthNonce(nonce);
        if (!nonceRecord) {
            return NextResponse.json(
                { error: "Sign-in nonce expired or already used." },
                { status: 401 },
            );
        }

        const message = signInMessage(nonceRecord.issuedAt, nonce);
        const sigOk = verifyWalletSignedMessage({ address, publicKey, signature, message });
        if (!sigOk) {
            return NextResponse.json(
                { error: "Wallet signature verification failed." },
                { status: 401 },
            );
        }

        const role = resolveRoleForAddress(address);
        if (!role) {
            return NextResponse.json(
                {
                    error: "This wallet is not the Aleatory admin. Jurors vote at /genuary/jury on the site.",
                },
                { status: 403 },
            );
        }

        const session = {
            address,
            role,
            exp: Date.now() + SESSION_TTL_SEC * 1000,
        };
        const token = signSessionToken(session);

        await appendAuditLog({
            actor: address,
            action: "auth.signin",
            target: role,
            before: null,
            after: { role },
        });

        const res = NextResponse.json({ session });
        res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
        return res;
    });
}
