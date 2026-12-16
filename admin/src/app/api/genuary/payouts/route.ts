import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    OperationError,
    recordPreparedPayout,
    verifyAndTransitionConfirmingPayout,
} from "@/lib/genuary-ops";
import type { GenuaryPayoutKey } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

/**
 * Records a signed operation hash against a valid `"awaiting-signature"`
 * payout record, moves it to `"confirming"`, and runs TzKT verification.
 */
export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown; opHash?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const awardId = typeof body.award === "string" ? (body.award as GenuaryPayoutKey) : null;
        const opHash = typeof body.opHash === "string" ? body.opHash.trim() : "";
        if (!awardId || !opHash) {
            return NextResponse.json(
                { error: "Award and operation hash are required." },
                { status: 400 },
            );
        }

        try {
            const payout = await recordPreparedPayout(awardId, opHash, session.address);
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

/**
 * Re-checks a `"confirming"` payout on TzKT, transitioning to `"paid"` on
 * confirmation or `"needs-review"` on mismatch.
 */
export async function PATCH(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const awardId = typeof body.award === "string" ? (body.award as GenuaryPayoutKey) : null;
        if (!awardId) {
            return NextResponse.json({ error: "Invalid award." }, { status: 400 });
        }

        try {
            const payout = await verifyAndTransitionConfirmingPayout(awardId, session.address);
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
