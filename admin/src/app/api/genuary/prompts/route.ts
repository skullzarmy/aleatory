import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    appendAuditLog,
    getAllPrompts,
    revalidatePublicGenuary,
    savePrompt,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { day?: unknown; title?: unknown; credit?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const day = Number(body.day);
        if (!Number.isInteger(day) || day < 1 || day > 31) {
            return NextResponse.json({ error: "Day must be 1 to 31." }, { status: 400 });
        }
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const credit = typeof body.credit === "string" ? body.credit.trim() : undefined;

        const beforeAll = await getAllPrompts();
        const before = beforeAll[day] ?? null;
        const afterAll = await savePrompt(day, { title, credit });
        const after = afterAll[day] ?? null;

        await appendAuditLog({
            actor: session.address,
            action: "prompt.save",
            target: `Day ${day}`,
            before,
            after,
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, prompt: after });
    });
}
