import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { buildPayoutExportBatch, OperationError, prepareAwardPayout } from "@/lib/genuary-ops";
import type { GenuaryPayoutKey } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown; replace?: unknown };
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
            const payout = await prepareAwardPayout(awardId, session.address, {
                replace: body.replace === true,
            });
            const foundOnChain = payout.status !== "awaiting-signature";
            const exportBatch = buildPayoutExportBatch(awardId, payout);
            return NextResponse.json({
                ok: true,
                payout,
                foundOnChain,
                transfers: payout.transfers,
                payoutWallet: exportBatch.payoutWallet,
                exportBatch,
            });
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
