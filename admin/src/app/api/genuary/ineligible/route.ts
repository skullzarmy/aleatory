import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    appendAuditLog,
    getIneligibleAdditions,
    markIneligibleRemoved,
    revalidatePublicGenuary,
    saveIneligibleAddition,
} from "@/lib/genuary-store";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";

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
                { error: "Wallet address must be a valid tz1, tz2, tz3, or tz4 address." },
                { status: 400 },
            );
        }
        if (!reason) {
            return NextResponse.json({ error: "A reason is required." }, { status: 400 });
        }

        const beforeAll = await getIneligibleAdditions();
        const before = beforeAll[address] ?? null;
        await saveIneligibleAddition(address, reason);
        const afterAll = await getIneligibleAdditions();

        await appendAuditLog({
            actor: session.address,
            action: "ineligible.add",
            target: address,
            before,
            after: afterAll[address],
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, entry: afterAll[address] });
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
            return NextResponse.json(
                { error: "Wallet address must be a valid tz1, tz2, tz3, or tz4 address." },
                { status: 400 },
            );
        }

        const beforeAll = await getIneligibleAdditions();
        const before = beforeAll[address] ?? null;
        if (!before) {
            return NextResponse.json(
                { error: "Wallet is not on the console ineligible list." },
                { status: 404 },
            );
        }
        const after = await markIneligibleRemoved(address, reason || "Removed");

        await appendAuditLog({
            actor: session.address,
            action: "ineligible.remove",
            target: address,
            before,
            after,
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, entry: after });
    });
}
