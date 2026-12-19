import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    finalizeCollectorsCup,
    OperationError,
    previewFinalCollectorsCup,
    reopenCollectorsCup,
} from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        let body: { action?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const action = typeof body.action === "string" ? body.action : "finalize";
        try {
            if (action === "preview") {
                const preview = await previewFinalCollectorsCup();
                return NextResponse.json({ ok: true, preview });
            }
            if (action === "reopen") {
                const reason = typeof body.reason === "string" ? body.reason : "";
                await reopenCollectorsCup(reason, session.address);
                return NextResponse.json({ ok: true });
            }
            if (action === "finalize") {
                const result = await finalizeCollectorsCup(session.address);
                return NextResponse.json({ ok: true, result });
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
