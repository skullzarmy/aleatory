import { NextResponse } from "next/server";
import { getSessionFromCookies, verifyWalletSignedMessage } from "@/lib/auth";
import {
    GENUARY_AWARDS,
    appendAuditLog,
    getAllBallots,
    getGenuaryNow,
    getJurors,
    saveBallot,
    type GenuaryAwardId,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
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

    const awardId = typeof body.award === "string" ? (body.award as GenuaryAwardId) : null;
    const schedule = GENUARY_AWARDS.find((a) => a.id === awardId);
    if (!schedule) {
        return NextResponse.json({ error: "Invalid award." }, { status: 400 });
    }

    const nowMs = getGenuaryNow().getTime();
    const votingOpen =
        nowMs >= Date.parse(schedule.votingStartIso) && nowMs < Date.parse(schedule.votingEndIso);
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
    const signedAt = typeof body.signedAt === "string" ? body.signedAt : "";
    const publicKey = typeof body.publicKey === "string" ? body.publicKey.trim() : "";
    const signature = typeof body.signature === "string" ? body.signature.trim() : "";
    const ballotJson = typeof body.ballotJson === "string" ? body.ballotJson : "";

    if (ranking.length === 0 || ranking.length > 3 || new Set(ranking).size !== ranking.length) {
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
    if (!publicKey || !signature || !ballotJson || !signedAt) {
        return NextResponse.json({ error: "Signed ballot payload is required." }, { status: 400 });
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

    const verified = verifyWalletSignedMessage({
        address: session.address,
        publicKey,
        signature,
        message: ballotJson,
    });
    if (!verified) {
        return NextResponse.json(
            { error: "Ballot signature verification failed." },
            { status: 401 },
        );
    }

    const allBefore = await getAllBallots();
    const before = allBefore[schedule.id]?.[session.address] ?? null;
    const stored = { ranking, conflicts, signature, signedAt };
    await saveBallot(schedule.id, session.address, stored);

    await appendAuditLog({
        actor: session.address,
        action: "ballot.submit",
        target: schedule.label,
        before,
        after: stored,
    });

    return NextResponse.json({ ok: true, ballot: stored });
}
