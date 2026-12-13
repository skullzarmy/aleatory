import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import {
    GENUARY_AWARDS,
    appendAuditLog,
    getAllPayouts,
    revalidatePublicGenuary,
    savePayout,
    type GenuaryAwardId,
} from "@/lib/genuary-store";
import type { PayoutTransfer } from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    const session = await getSessionFromCookies();
    if (!session || session.role !== "admin") {
        return NextResponse.json({ error: "Admin session required." }, { status: 403 });
    }

    let body: { award?: unknown; transfers?: unknown; opHash?: unknown };
    try {
        body = (await request.json()) as typeof body;
    } catch {
        return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }

    const awardId = typeof body.award === "string" ? (body.award as GenuaryAwardId) : null;
    const schedule = GENUARY_AWARDS.find((a) => a.id === awardId);
    if (!schedule) {
        return NextResponse.json({ error: "Invalid award." }, { status: 400 });
    }
    const opHash = typeof body.opHash === "string" ? body.opHash.trim() : "";
    const transfers = Array.isArray(body.transfers) ? (body.transfers as PayoutTransfer[]) : [];
    if (!opHash || transfers.length === 0) {
        return NextResponse.json(
            { error: "Operation hash and transfer list are required." },
            { status: 400 },
        );
    }

    const beforeAll = await getAllPayouts();
    const before = beforeAll[schedule.id] ?? null;
    const payout = {
        transfers,
        opHash,
        paidAt: new Date().toISOString(),
    };
    await savePayout(schedule.id, payout);

    await appendAuditLog({
        actor: session.address,
        action: "payout.record",
        target: schedule.label,
        before,
        after: payout,
    });
    await revalidatePublicGenuary();

    return NextResponse.json({ ok: true, payout });
}
