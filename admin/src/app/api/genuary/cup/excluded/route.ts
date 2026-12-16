import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { invalidateAdminCupCache } from "@/lib/genuary-cup-chain";
import { cupTransactionKey } from "@/lib/genuary-cup-core.mjs";
import {
    appendAuditLog,
    getCupExclusions,
    markCupExclusionRemoved,
    revalidatePublicGenuary,
    saveCupExclusion,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const OP_HASH_RE = /^o[1-9A-HJ-NP-Za-km-z]{45,60}$/;

function parseContentIndex(raw: unknown): number | null {
    if (raw === undefined || raw === null || raw === "") return null;
    const n = typeof raw === "number" ? raw : Number.parseInt(String(raw), 10);
    return Number.isInteger(n) && n >= 0 ? n : Number.NaN;
}

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { opHash?: unknown; contentIndex?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const opHash = typeof body.opHash === "string" ? body.opHash.trim() : "";
        const contentIndex = parseContentIndex(body.contentIndex);
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!OP_HASH_RE.test(opHash)) {
            return NextResponse.json(
                { error: "Operation hash must be a valid Tezos op hash (starts with o)." },
                { status: 400 },
            );
        }
        if (typeof contentIndex === "number" && Number.isNaN(contentIndex)) {
            return NextResponse.json(
                { error: "Content index must be a non-negative integer when set." },
                { status: 400 },
            );
        }
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const key = cupTransactionKey(opHash, contentIndex);
        const before = (await getCupExclusions())[key] ?? null;
        const after = await saveCupExclusion(opHash, contentIndex, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.exclude",
            target: key,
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
        let body: { key?: unknown; opHash?: unknown; contentIndex?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!reason) {
            return NextResponse.json({ error: "Reason is required." }, { status: 400 });
        }
        const key =
            typeof body.key === "string" && body.key.trim()
                ? body.key.trim()
                : typeof body.opHash === "string"
                  ? cupTransactionKey(body.opHash.trim(), parseContentIndex(body.contentIndex))
                  : "";
        if (!key) {
            return NextResponse.json(
                { error: "Transaction key or op hash is required." },
                { status: 400 },
            );
        }
        const before = (await getCupExclusions())[key] ?? null;
        if (!before) {
            return NextResponse.json({ error: "Excluded transaction not found." }, { status: 404 });
        }
        const after = await markCupExclusionRemoved(key, reason);
        invalidateAdminCupCache();
        await appendAuditLog({
            actor: session.address,
            action: "cup.restore",
            target: key,
            before,
            after,
        });
        await revalidatePublicGenuary();
        return NextResponse.json({ ok: true, entry: after });
    });
}
