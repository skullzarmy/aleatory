import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { cancelPreparedPayout, OperationError } from "@/lib/genuary-ops";
import type { GenuaryPayoutKey } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const awardId = typeof body.award === "string" ? (body.award as GenuaryPayoutKey) : null;
        if (!awardId) {
            return NextResponse.json({ error: "Invalid award." }, { status: 400 });
        }

        const reason = typeof body.reason === "string" ? body.reason : "";

        try {
            const { payout, foundOnChain } = await cancelPreparedPayout(
                awardId,
                reason,
                session.address,
            );
            return NextResponse.json({ ok: true, payout, foundOnChain });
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
