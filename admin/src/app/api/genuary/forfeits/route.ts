import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { forfeitDayPrize, OperationError } from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { day?: unknown; category?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const day = Number(body.day);
        const category = body.category === "ineligible" ? "ineligible" : "unclaimed";
        const reason = typeof body.reason === "string" ? body.reason : "";

        try {
            const { forfeit, result } = await forfeitDayPrize({
                day,
                category,
                reason,
                actor: session.address,
            });
            return NextResponse.json({ ok: true, forfeit, result });
        } catch (err) {
            if (err instanceof OperationError) {
                return NextResponse.json({ error: err.message }, { status: err.status });
            }
            throw err;
        }
    });
}
