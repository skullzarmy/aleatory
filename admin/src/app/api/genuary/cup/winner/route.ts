import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    confirmCupWinnerEligibility,
    OperationError,
    passCupWinnerToNext,
} from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { action?: unknown; note?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }
        const action = typeof body.action === "string" ? body.action : "";
        try {
            if (action === "confirm-eligibility") {
                const note = typeof body.note === "string" ? body.note : "";
                const result = await confirmCupWinnerEligibility(note, session.address);
                return NextResponse.json({ ok: true, result });
            }
            if (action === "forfeit") {
                const reason = typeof body.reason === "string" ? body.reason : "";
                const out = await passCupWinnerToNext(reason, session.address);
                return NextResponse.json({ ok: true, ...out });
            }
            return NextResponse.json({ error: "Invalid action." }, { status: 400 });
        } catch (err) {
            if (err instanceof OperationError) {
                return NextResponse.json({ error: err.message }, { status: err.status });
            }
            throw err;
        }
    });
}
