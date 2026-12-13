import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { recomputeDayDrawAdmin } from "@/lib/genuary-chain";
import {
    appendAuditLog,
    getAllDrawResults,
    getAllFreeEntries,
    getGenuaryNow,
    revalidatePublicGenuary,
    saveDayFreeEntries,
    saveDrawResult,
} from "@/lib/genuary-store";
import { dayCutoffIso } from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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
    if (!Number.isInteger(day) || day < 1 || day > 31) {
        return NextResponse.json({ error: "Day must be 1 to 31." }, { status: 400 });
    }

    const now = getGenuaryNow();
    const cutoff = dayCutoffIso(day);
    if (now.getTime() < Date.parse(cutoff)) {
        return NextResponse.json(
            { error: `Day ${day} cannot be closed before its UTC cutoff (${cutoff}).` },
            { status: 409 },
        );
    }

    const closedAt = now.toISOString();
    const { result, error } = await recomputeDayDrawAdmin(day, closedAt);
    if (!result) {
        return NextResponse.json(
            { error: error || `Could not compute draw for Day ${day}.` },
            { status: 409 },
        );
    }

    const allFree = await getAllFreeEntries();
    const currentFree = allFree[day] ?? { entries: [] };
    const lockedFree = { ...currentFree, closedAt };
    await saveDayFreeEntries(day, lockedFree);

    const prevResults = await getAllDrawResults();
    const before = prevResults[day] ?? null;
    await saveDrawResult(day, result);

    await appendAuditLog({
        actor: session.address,
        action: "day.close",
        target: `Day ${day}`,
        before,
        after: {
            closedAt,
            freeEntryCount: lockedFree.entries.length,
            winner: result.winner,
            digest: result.digest,
            seedBlock: result.seedBlock,
        },
    });
    await revalidatePublicGenuary();

    return NextResponse.json({ ok: true, result });
}
