import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { invalidateAdminCupCache } from "@/lib/genuary-cup-chain";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import {
    appendAuditLog,
    getCupDisqualifications,
    markCupDisqualificationRemoved,
    revalidatePublicGenuary,
    saveCupDisqualification,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { address?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const address = typeof body.address === "string" ? body.address.trim() : "";
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!isTezosWalletAddress(address)) {
            return NextResponse.json(
                { error: "Address must be a valid Tezos wallet address." },
                { status: 400 },
            );
        }
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const before = (await getCupDisqualifications())[address] ?? null;
        const after = await saveCupDisqualification(address, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.disqualify",
            target: address,
            before,
            after,
        });
        await revalidatePublicGenuary();
        return NextResponse.json({ ok: true, entry: after });
    });
}

export async function DELETE(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { address?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const address = typeof body.address === "string" ? body.address.trim() : "";
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!isTezosWalletAddress(address)) {
            return NextResponse.json({ error: "Valid wallet address required." }, { status: 400 });
        }
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const before = (await getCupDisqualifications())[address] ?? null;
        if (!before) {
            return NextResponse.json({ error: "Wallet is not disqualified." }, { status: 404 });
        }
        const after = await markCupDisqualificationRemoved(address, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.reinstate",
            target: address,
            before,
            after,
        });
        await revalidatePublicGenuary();
        return NextResponse.json({ ok: true, entry: after });
    });
}
