import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { invalidateAdminCupCache } from "@/lib/genuary-cup-chain";
import { canonicalWalletPairKey } from "@/lib/genuary-cup-core.mjs";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import {
    appendAuditLog,
    getCupLinks,
    markCupLinkRemoved,
    revalidatePublicGenuary,
    saveCupLink,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { walletA?: unknown; walletB?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const walletA = typeof body.walletA === "string" ? body.walletA.trim() : "";
        const walletB = typeof body.walletB === "string" ? body.walletB.trim() : "";
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!isTezosWalletAddress(walletA) || !isTezosWalletAddress(walletB)) {
            return NextResponse.json(
                { error: "Both addresses must be valid Tezos wallet addresses." },
                { status: 400 },
            );
        }
        if (walletA === walletB) {
            return NextResponse.json({ error: "Select two distinct wallets." }, { status: 400 });
        }
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const pairKey = canonicalWalletPairKey(walletA, walletB);
        const before = (await getCupLinks())[pairKey] ?? null;
        const after = await saveCupLink(walletA, walletB, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.link",
            target: `${after.walletA} & ${after.walletB}`,
            before,
            after,
        });
        await revalidatePublicGenuary();
        return NextResponse.json({ ok: true, link: after });
    });
}

export async function DELETE(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { walletA?: unknown; walletB?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const walletA = typeof body.walletA === "string" ? body.walletA.trim() : "";
        const walletB = typeof body.walletB === "string" ? body.walletB.trim() : "";
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!isTezosWalletAddress(walletA) || !isTezosWalletAddress(walletB)) {
            return NextResponse.json(
                { error: "Both wallet addresses are required." },
                { status: 400 },
            );
        }
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const pairKey = canonicalWalletPairKey(walletA, walletB);
        const before = (await getCupLinks())[pairKey] ?? null;
        if (!before) {
            return NextResponse.json({ error: "Wallet link not found." }, { status: 404 });
        }
        const after = await markCupLinkRemoved(walletA, walletB, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.unlink",
            target: `${before.walletA} & ${before.walletB}`,
            before,
            after,
        });
        await revalidatePublicGenuary();
        return NextResponse.json({ ok: true, link: after });
    });
}
