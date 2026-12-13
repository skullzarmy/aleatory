import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { checkCutoffFinality, recomputeDayDrawAdmin, scanChainEntries } from "@/lib/genuary-chain";
import {
    appendAuditLog,
    getAllDrawResults,
    getGenuaryNow,
    mutateDayFreeEntries,
    revalidatePublicGenuary,
    saveDrawResult,
} from "@/lib/genuary-store";
import { dayCutoffIso } from "@/lib/genuary-draw-core.mjs";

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
        if (!Number.isInteger(day) || day < 1 || day > 31) {
            return NextResponse.json({ error: "Day must be 1 to 31." }, { status: 400 });
        }

        const existingResults = await getAllDrawResults();

        // 1. Closed means frozen: refuse closing an already closed day.
        if (existingResults[day]) {
            return NextResponse.json({ error: `Day ${day} is already closed.` }, { status: 409 });
        }

        // 2. Order: Day N requires Day N-1 to be closed so wins and rollovers carry forward.
        if (day > 1 && !existingResults[day - 1]) {
            return NextResponse.json({ error: `Close Day ${day - 1} first.` }, { status: 409 });
        }

        const now = getGenuaryNow();
        const cutoff = dayCutoffIso(day);
        if (now.getTime() < Date.parse(cutoff)) {
            return NextResponse.json(
                { error: `Day ${day} cannot be closed before its UTC cutoff (${cutoff}).` },
                { status: 409 },
            );
        }

        // 3. Finality: cutoff block must have at least 2 blocks after it and TzKT head >= +2.
        const finality = await checkCutoffFinality(day);
        if (!finality.settled) {
            return NextResponse.json({ error: finality.reason }, { status: 409 });
        }

        // 4. Fresh data: force a fresh chain scan taken after the cutoff block settled.
        const freshChain = await scanChainEntries(true);
        const closedAt = now.toISOString();
        const { result, error } = await recomputeDayDrawAdmin(
            day,
            closedAt,
            freshChain,
            finality.seedBlock,
        );
        if (!result) {
            return NextResponse.json(
                { error: error || `Could not compute draw for Day ${day}.` },
                { status: 409 },
            );
        }

        const { after: lockedFree } = await mutateDayFreeEntries(day, (current) => ({
            next: { ...current, closedAt },
            result: true,
        }));

        await saveDrawResult(day, result);

        await appendAuditLog({
            actor: session.address,
            action: "day.close",
            target: `Day ${day}`,
            before: null,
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
    });
}
