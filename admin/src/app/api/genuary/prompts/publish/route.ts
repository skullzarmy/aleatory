import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    appendAuditLog,
    getAllPrompts,
    getPromptsPublishedAt,
    publishAllPrompts,
    revalidatePublicGenuary,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST() {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        const [prompts, alreadyPublishedAt] = await Promise.all([
            getAllPrompts(),
            getPromptsPublishedAt(),
        ]);
        if (alreadyPublishedAt) {
            return NextResponse.json({ ok: true, publishedAt: alreadyPublishedAt });
        }

        const missing: number[] = [];
        for (let d = 1; d <= 31; d++) {
            if (!prompts[d]?.title?.trim()) missing.push(d);
        }
        if (missing.length > 0) {
            return NextResponse.json(
                {
                    error: `All 31 prompts must have titles before publishing (missing ${missing.length} day${missing.length === 1 ? "" : "s"}).`,
                },
                { status: 409 },
            );
        }

        const publishedAt = await publishAllPrompts();
        await appendAuditLog({
            actor: session.address,
            action: "prompts.publish",
            target: "All 31 prompts",
            before: null,
            after: { publishedAt, count: 31 },
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, publishedAt });
    });
}
