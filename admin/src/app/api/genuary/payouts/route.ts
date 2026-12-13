import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { scanChainEntries, verifyPayoutOperationOnChain } from "@/lib/genuary-chain";
import {
    checkAwardPayoutReadiness,
    computeServerAwardTransfers,
    findAwardSchedule,
    transfersMatchExactly,
} from "@/lib/genuary-rules";
import {
    appendAuditLog,
    deletePayout,
    getAllDrawResults,
    getAllPayouts,
    getAllPicks,
    revalidatePublicGenuary,
    savePayout,
    type StoredPayout,
} from "@/lib/genuary-store";
import type { PayoutTransfer } from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

/**
 * Records a newly signed payout operation as "Confirming", then checks TzKT
 * to verify the operation is applied, sent from the admin wallet, and matches
 * the server-computed transfers before marking it "Paid".
 */
export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown; transfers?: unknown; opHash?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const schedule = findAwardSchedule(typeof body.award === "string" ? body.award : null);
        if (!schedule) {
            return NextResponse.json({ error: "Invalid award." }, { status: 400 });
        }
        const opHash = typeof body.opHash === "string" ? body.opHash.trim() : "";
        const submittedTransfers = Array.isArray(body.transfers)
            ? (body.transfers as PayoutTransfer[])
            : [];
        if (!opHash || submittedTransfers.length === 0) {
            return NextResponse.json(
                { error: "Operation hash and transfer list are required." },
                { status: 400 },
            );
        }

        const [existingPayouts, results, picks, chain] = await Promise.all([
            getAllPayouts(),
            getAllDrawResults(),
            getAllPicks(),
            scanChainEntries(),
        ]);

        // 1. One payment per award.
        if (existingPayouts[schedule.id]) {
            return NextResponse.json(
                { error: `A payout record already exists for ${schedule.label}.` },
                { status: 409 },
            );
        }

        // 2. Award must be ready (all days closed and pick published).
        const readiness = checkAwardPayoutReadiness(schedule, results, picks);
        if (!readiness.ready) {
            return NextResponse.json(
                { error: readiness.message ?? `${schedule.label} is not ready to pay.` },
                { status: 409 },
            );
        }

        // 3. Server computes the exact batch; browser list only confirms match.
        const plannedTransfers = computeServerAwardTransfers(
            schedule,
            results,
            picks,
            chain.eligibleEntries,
        );
        if (plannedTransfers.length === 0) {
            return NextResponse.json(
                { error: `No transfers computed for ${schedule.label}.` },
                { status: 409 },
            );
        }
        if (!transfersMatchExactly(submittedTransfers, plannedTransfers)) {
            return NextResponse.json(
                {
                    error: "Submitted transfer list does not match the server-computed payout batch. Refresh and try again.",
                },
                { status: 409 },
            );
        }

        const nowIso = new Date().toISOString();
        const confirmingRecord: StoredPayout = {
            status: "confirming",
            transfers: plannedTransfers,
            opHash,
            sender: session.address,
            paidAt: nowIso,
        };
        await savePayout(schedule.id, confirmingRecord);

        await appendAuditLog({
            actor: session.address,
            action: "payout.confirming",
            target: schedule.label,
            before: null,
            after: confirmingRecord,
        });

        // 4. Verify on chain via TzKT immediately (may still be pending indexing).
        const check = await verifyPayoutOperationOnChain({
            opHash,
            expectedSender: session.address,
            expectedTransfers: plannedTransfers,
        });

        if (check.status === "mismatch") {
            await deletePayout(schedule.id);
            await appendAuditLog({
                actor: session.address,
                action: "payout.mismatch",
                target: schedule.label,
                before: confirmingRecord,
                after: { opHash, details: check.details },
            });
            return NextResponse.json(
                {
                    error: "Operation doesn't match the planned payout",
                    details: check.details,
                },
                { status: 409 },
            );
        }

        if (check.status === "confirmed") {
            const paidRecord: StoredPayout = {
                ...confirmingRecord,
                status: "paid",
                confirmedAt: new Date().toISOString(),
            };
            await savePayout(schedule.id, paidRecord);
            await appendAuditLog({
                actor: session.address,
                action: "payout.record",
                target: schedule.label,
                before: confirmingRecord,
                after: paidRecord,
            });
            await revalidatePublicGenuary();
            return NextResponse.json({ ok: true, payout: paidRecord });
        }

        return NextResponse.json({ ok: true, payout: confirmingRecord });
    });
}

/**
 * Re-checks a "Confirming" payout against TzKT and promotes it to "Paid" once
 * confirmed, or removes it and reports mismatch details if it doesn't match.
 */
export async function PATCH(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { award?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const schedule = findAwardSchedule(typeof body.award === "string" ? body.award : null);
        if (!schedule) {
            return NextResponse.json({ error: "Invalid award." }, { status: 400 });
        }

        const payouts = await getAllPayouts();
        const existing = payouts[schedule.id];
        if (!existing) {
            return NextResponse.json({ error: "No payout record found." }, { status: 404 });
        }
        if (existing.status === "paid") {
            return NextResponse.json({ ok: true, payout: existing });
        }

        const check = await verifyPayoutOperationOnChain({
            opHash: existing.opHash,
            expectedSender: existing.sender || session.address,
            expectedTransfers: existing.transfers,
        });

        if (check.status === "mismatch") {
            await deletePayout(schedule.id);
            await appendAuditLog({
                actor: session.address,
                action: "payout.mismatch",
                target: schedule.label,
                before: existing,
                after: { opHash: existing.opHash, details: check.details },
            });
            return NextResponse.json(
                {
                    error: "Operation doesn't match the planned payout",
                    details: check.details,
                },
                { status: 409 },
            );
        }

        if (check.status === "confirmed") {
            const paidRecord: StoredPayout = {
                ...existing,
                status: "paid",
                confirmedAt: new Date().toISOString(),
            };
            await savePayout(schedule.id, paidRecord);
            await appendAuditLog({
                actor: session.address,
                action: "payout.record",
                target: schedule.label,
                before: existing,
                after: paidRecord,
            });
            await revalidatePublicGenuary();
            return NextResponse.json({ ok: true, payout: paidRecord });
        }

        return NextResponse.json({ ok: true, payout: existing });
    });
}
