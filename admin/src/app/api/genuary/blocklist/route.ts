import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { invalidateAdminChainCache } from "@/lib/genuary-chain";
import {
    appendAuditLog,
    getBlocklistAdditions,
    markBlocklistRemoved,
    revalidatePublicGenuary,
    saveBlocklistAddition,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const KT1_RE = /^KT1[1-9A-HJ-NP-Za-km-z]{33}$/;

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
        if (!KT1_RE.test(address)) {
            return NextResponse.json(
                { error: "Generator address must be a valid KT1." },
                { status: 400 },
            );
        }
        if (!reason) {
            return NextResponse.json({ error: "A reason is required." }, { status: 400 });
        }

        const beforeAll = await getBlocklistAdditions();
        const before = beforeAll[address] ?? null;
        await saveBlocklistAddition(address, reason);
        invalidateAdminChainCache();
        const afterAll = await getBlocklistAdditions();

        await appendAuditLog({
            actor: session.address,
            action: "blocklist.add",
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
        if (!KT1_RE.test(address)) {
            return NextResponse.json(
                { error: "Generator address must be a valid KT1." },
                { status: 400 },
            );
        }

        const beforeAll = await getBlocklistAdditions();
        const before = beforeAll[address] ?? null;
        if (!before) {
            return NextResponse.json(
                { error: "Generator is not on the console blocklist." },
                { status: 404 },
            );
        }
        const after = await markBlocklistRemoved(address, reason || "Removed");
        invalidateAdminChainCache();

        await appendAuditLog({
            actor: session.address,
            action: "blocklist.remove",
            target: address,
            before,
            after,
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, entry: after });
    });
}
