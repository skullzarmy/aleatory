import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { OperationError, executeAtomicCloseDay } from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { day?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const day = Number(body.day);
        try {
            const result = await executeAtomicCloseDay(day, session.address);
            return NextResponse.json({ ok: true, result });
        } catch (err) {
            if (err instanceof OperationError) {
                return NextResponse.json({ error: err.message }, { status: err.status });
            }
            throw err;
        }
    });
}
