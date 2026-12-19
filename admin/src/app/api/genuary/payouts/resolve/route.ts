import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { OperationError, resolveNeedsReviewPayout } from "@/lib/genuary-ops";
import type { GenuaryPayoutKey } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown; outcome?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const awardId = typeof body.award === "string" ? (body.award as GenuaryPayoutKey) : null;
        const outcome = body.outcome === "paid" || body.outcome === "clear" ? body.outcome : null;
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";

        if (!awardId || !outcome) {
            return NextResponse.json(
                { error: "Award and outcome ('paid' or 'clear') are required." },
                { status: 400 },
            );
        }

        try {
            const payout = await resolveNeedsReviewPayout(
                awardId,
                outcome,
                reason,
                session.address,
            );
            return NextResponse.json({ ok: true, payout });
        } catch (err) {
            if (err instanceof OperationError) {
                return NextResponse.json(
                    { error: err.message, details: err.details, payout: err.payout },
                    { status: err.status },
                );
            }
            throw err;
        }
    });
}
