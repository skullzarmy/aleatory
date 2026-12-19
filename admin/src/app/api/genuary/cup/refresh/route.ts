import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { computeAdminCollectorsCup, invalidateAdminCupCache } from "@/lib/genuary-cup-chain";

export const dynamic = "force-dynamic";

export async function POST() {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }
        invalidateAdminCupCache();
        const live = await computeAdminCollectorsCup({ force: true });
        return NextResponse.json({ ok: true, live });
    });
}
