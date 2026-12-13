import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { awardForDay } from "@/lib/genuary-rules";
import {
    appendAuditLog,
    deleteDrawResult,
    getAllDrawResults,
    getAllPayouts,
    mutateDayFreeEntries,
    revalidatePublicGenuary,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { day?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const day = Number(body.day);
        const reason = typeof body.reason === "string" ? body.reason.trim() : "";
        if (!Number.isInteger(day) || day < 1 || day > 31) {
            return NextResponse.json({ error: "Day must be 1 to 31." }, { status: 400 });
        }
        if (!reason) {
            return NextResponse.json(
                { error: "A reason is required to reopen a day." },
                { status: 400 },
            );
        }

        const [results, payouts] = await Promise.all([getAllDrawResults(), getAllPayouts()]);
        const existing = results[day];
        if (!existing) {
            return NextResponse.json({ error: `Day ${day} is not closed.` }, { status: 409 });
        }

        if (day < 31 && results[day + 1]) {
            return NextResponse.json(
                { error: `Day ${day + 1} is already closed. Reopen Day ${day + 1} first.` },
                { status: 409 },
            );
        }

        const awardId = awardForDay(day);
        if (payouts[awardId] && payouts[awardId]?.status !== "cancelled") {
            return NextResponse.json(
                { error: `Cannot reopen Day ${day}: its prize payout has already been recorded.` },
                { status: 409 },
            );
        }
        if (day === 31 && payouts.grand && payouts.grand.status !== "cancelled") {
            return NextResponse.json(
                {
                    error: "Cannot reopen Day 31: the grand prize payout has already been recorded.",
                },
                { status: 409 },
            );
        }

        await deleteDrawResult(day);
        await mutateDayFreeEntries(day, (current) => ({
            next: { entries: current.entries },
            result: true,
        }));

        await appendAuditLog({
            actor: session.address,
            action: "day.reopen",
            target: `Day ${day}`,
            before: existing,
            after: { reason },
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, day });
    });
}
