import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import { scanChainEntries } from "@/lib/genuary-chain";
import { filterEligibleAwardEntries, grandShortlist } from "@/lib/genuary-jury-core";
import { findAwardSchedule } from "@/lib/genuary-rules";
import {
    appendAuditLog,
    getAllPayouts,
    getAllPicks,
    getAllSaves,
    getEffectiveBlocklistSet,
    getEffectiveIneligibleSet,
    getGenuaryNow,
    getJurors,
    revalidatePublicGenuary,
    savePick,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: {
            award?: unknown;
            generator?: unknown;
            announcement?: unknown;
            declined?: unknown;
            splitGenerators?: unknown;
            splitWinners?: unknown;
        };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const schedule = findAwardSchedule(typeof body.award === "string" ? body.award : null);
        if (!schedule) {
            return NextResponse.json({ error: "Invalid award." }, { status: 400 });
        }

        // Picks can be published only after voting closes.
        const now = getGenuaryNow();
        if (now.getTime() < Date.parse(schedule.votingEndIso)) {
            return NextResponse.json(
                {
                    error: `Voting for ${schedule.label} has not closed yet (closes ${schedule.votingEndIso}).`,
                },
                { status: 409 },
            );
        }

        // A prepared or sent payout pays the current pick; changing the pick
        // under it would pay one winner and announce another.
        const payout = (await getAllPayouts())[schedule.id];
        if (payout && payout.status !== "cancelled") {
            return NextResponse.json(
                {
                    error: `The ${schedule.label} payout is already ${payout.status}. Cancel it before changing the pick.`,
                },
                { status: 409 },
            );
        }

        const generator = typeof body.generator === "string" ? body.generator.trim() : "";
        const announcement = typeof body.announcement === "string" ? body.announcement.trim() : "";
        const declined = body.declined === true;
        if (!announcement) {
            return NextResponse.json({ error: "Aleatory's note is required." }, { status: 400 });
        }

        if (declined) {
            if (schedule.id !== "grand") {
                return NextResponse.json(
                    { error: "Only the grand prize can be declined by the jury." },
                    { status: 400 },
                );
            }
            const beforeAll = await getAllPicks();
            const before = beforeAll.grand ?? null;
            const pick = {
                generator: "",
                wallet: "",
                announcement,
                publishedAt: now.toISOString(),
                declined: true,
            };
            await savePick("grand", pick);
            await appendAuditLog({
                actor: session.address,
                action: "pick.decline",
                target: schedule.label,
                before,
                after: pick,
            });
            await revalidatePublicGenuary();
            return NextResponse.json({ ok: true, pick });
        }

        if (!generator) {
            return NextResponse.json({ error: "Generator address is required." }, { status: 400 });
        }

        // Validate generator(s) against award's eligible entries and derive wallet/creators from chain.
        const [chain, blocked, ineligible, beforeAll, saves, jurors] = await Promise.all([
            scanChainEntries(),
            getEffectiveBlocklistSet(),
            getEffectiveIneligibleSet(),
            getAllPicks(),
            getAllSaves(),
            getJurors(),
        ]);
        const eligibleEntries = filterEligibleAwardEntries(
            chain.eligibleEntries,
            schedule,
            blocked,
            ineligible,
            grandShortlist({ picks: beforeAll, saves, jurors }),
        );
        const byAddr = new Map(eligibleEntries.map((e) => [e.address, e]));

        const primaryEntry = byAddr.get(generator);
        if (!primaryEntry || primaryEntry.creators.length === 0) {
            return NextResponse.json(
                { error: `Generator ${generator} is not an eligible entry for ${schedule.label}.` },
                { status: 400 },
            );
        }

        const rawSplitAddrs: string[] = [];
        if (Array.isArray(body.splitGenerators)) {
            for (const g of body.splitGenerators) {
                if (typeof g === "string" && g.trim()) rawSplitAddrs.push(g.trim());
            }
        } else if (Array.isArray(body.splitWinners)) {
            for (const w of body.splitWinners) {
                if (
                    typeof w === "object" &&
                    w !== null &&
                    typeof (w as { generator?: unknown }).generator === "string"
                ) {
                    rawSplitAddrs.push((w as { generator: string }).generator.trim());
                }
            }
        }

        let splitWinners: { generator: string; wallet: string }[] | undefined;
        if (rawSplitAddrs.length > 1) {
            const resolved: { generator: string; wallet: string }[] = [];
            for (const addr of [...new Set(rawSplitAddrs)]) {
                const entry = byAddr.get(addr);
                if (!entry || entry.creators.length === 0) {
                    return NextResponse.json(
                        {
                            error: `Split winner ${addr} is not an eligible entry for ${schedule.label}.`,
                        },
                        { status: 400 },
                    );
                }
                resolved.push({ generator: entry.address, wallet: entry.creators[0] });
            }
            if (resolved.length > 1) splitWinners = resolved;
        }

        const before = beforeAll[schedule.id] ?? null;
        const pick = {
            generator: primaryEntry.address,
            wallet: primaryEntry.creators[0],
            creators: [...primaryEntry.creators],
            announcement,
            publishedAt: now.toISOString(),
            ...(splitWinners ? { splitWinners } : {}),
        };
        await savePick(schedule.id, pick);

        await appendAuditLog({
            actor: session.address,
            action: "pick.publish",
            target: schedule.label,
            before,
            after: pick,
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, pick });
    });
}
