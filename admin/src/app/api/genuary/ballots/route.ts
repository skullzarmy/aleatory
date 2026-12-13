import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { ballotSignedMessage, getSessionFromCookies, verifyWalletSignedMessage } from "@/lib/auth";
import { scanChainEntries } from "@/lib/genuary-chain";
import { filterEligibleAwardEntries, findAwardSchedule } from "@/lib/genuary-rules";
import {
    appendAuditLog,
    getAwardBallots,
    getEffectiveBlocklistSet,
    getEffectiveIneligibleSet,
    getGenuaryNow,
    getJurors,
    saveBallot,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session) {
            return NextResponse.json({ error: "Sign in required." }, { status: 401 });
        }

        const jurors = await getJurors();
        if (session.role !== "juror" && !jurors.includes(session.address)) {
            return NextResponse.json(
                { error: "Juror wallet required to submit a ballot." },
                { status: 403 },
            );
        }

        let body: {
            award?: unknown;
            ranking?: unknown;
            conflicts?: unknown;
            signedAt?: unknown;
            publicKey?: unknown;
            signature?: unknown;
            ballotJson?: unknown;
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

        const nowMs = getGenuaryNow().getTime();
        const votingOpen =
            nowMs >= Date.parse(schedule.votingStartIso) &&
            nowMs < Date.parse(schedule.votingEndIso);
        if (!votingOpen) {
            return NextResponse.json(
                { error: `Voting for ${schedule.label} is currently closed.` },
                { status: 409 },
            );
        }

        const ranking = Array.isArray(body.ranking)
            ? body.ranking.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            : [];
        const conflicts = Array.isArray(body.conflicts)
            ? [
                  ...new Set(
                      body.conflicts.filter(
                          (x): x is string => typeof x === "string" && x.trim().length > 0,
                      ),
                  ),
              ]
            : [];
        const signedAt = typeof body.signedAt === "string" ? body.signedAt.trim() : "";
        const publicKey = typeof body.publicKey === "string" ? body.publicKey.trim() : "";
        const signature = typeof body.signature === "string" ? body.signature.trim() : "";
        const ballotJson = typeof body.ballotJson === "string" ? body.ballotJson : "";

        if (
            ranking.length === 0 ||
            ranking.length > 3 ||
            new Set(ranking).size !== ranking.length
        ) {
            return NextResponse.json(
                { error: "Select up to 3 distinct entries for your top 3." },
                { status: 400 },
            );
        }
        if (ranking.some((addr) => conflicts.includes(addr))) {
            return NextResponse.json(
                { error: "You cannot rank an entry you marked as a conflict." },
                { status: 400 },
            );
        }
        if (
            !publicKey ||
            !signature ||
            !ballotJson ||
            !signedAt ||
            !Number.isFinite(Date.parse(signedAt))
        ) {
            return NextResponse.json(
                { error: "Signed ballot payload is required." },
                { status: 400 },
            );
        }

        // Validate that every ranked and conflicted entry belongs to this award's eligible entries.
        const [chain, blocked, ineligible] = await Promise.all([
            scanChainEntries(),
            getEffectiveBlocklistSet(),
            getEffectiveIneligibleSet(),
        ]);
        const eligibleEntries = filterEligibleAwardEntries(
            chain.eligibleEntries,
            schedule,
            blocked,
            ineligible,
        );
        const eligibleSet = new Set(eligibleEntries.map((e) => e.address));
        for (const addr of [...ranking, ...conflicts]) {
            if (!eligibleSet.has(addr)) {
                return NextResponse.json(
                    {
                        error: `Entry ${addr} is not eligible for ${schedule.label}.`,
                    },
                    { status: 400 },
                );
            }
        }

        // Verify signed ballot JSON matches submitted fields and wallet signature.
        let parsedPayload: Record<string, unknown>;
        try {
            parsedPayload = JSON.parse(ballotJson) as Record<string, unknown>;
        } catch {
            return NextResponse.json({ error: "Malformed signed ballot JSON." }, { status: 400 });
        }
        if (
            parsedPayload.award !== schedule.id ||
            parsedPayload.juror !== session.address ||
            parsedPayload.signedAt !== signedAt ||
            JSON.stringify(parsedPayload.ranking) !== JSON.stringify(ranking) ||
            JSON.stringify(parsedPayload.conflicts) !== JSON.stringify(conflicts)
        ) {
            return NextResponse.json(
                { error: "Signed ballot payload does not match submission." },
                { status: 400 },
            );
        }

        const expectedMessage = ballotSignedMessage(signedAt, schedule.id, ballotJson);
        const verified = verifyWalletSignedMessage({
            address: session.address,
            publicKey,
            signature,
            message: expectedMessage,
        });
        if (!verified) {
            return NextResponse.json(
                { error: "Ballot signature verification failed." },
                { status: 401 },
            );
        }

        const existing = await getAwardBallots(schedule.id);
        const before = existing[session.address] ?? null;
        const stored = {
            ranking,
            conflicts,
            signature,
            publicKey,
            ballotJson,
            signedMessage: expectedMessage,
            signedAt,
        };
        await saveBallot(schedule.id, session.address, stored);

        await appendAuditLog({
            actor: session.address,
            action: "ballot.submit",
            target: schedule.label,
            before,
            after: stored,
        });

        return NextResponse.json({ ok: true, ballot: stored });
    });
}
