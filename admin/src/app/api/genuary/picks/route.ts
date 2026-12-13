import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import {
    GENUARY_AWARDS,
    appendAuditLog,
    getAllPicks,
    revalidatePublicGenuary,
    savePick,
    type GenuaryAwardId,
} from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    const session = await getSessionFromCookies();
    if (!session || session.role !== "admin") {
        return NextResponse.json({ error: "Admin session required." }, { status: 403 });
    }

    let body: {
        award?: unknown;
        generator?: unknown;
        wallet?: unknown;
        announcement?: unknown;
        splitWinners?: unknown;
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
    const generator = typeof body.generator === "string" ? body.generator.trim() : "";
    const wallet = typeof body.wallet === "string" ? body.wallet.trim() : "";
    const announcement = typeof body.announcement === "string" ? body.announcement.trim() : "";

    if (!generator || !wallet) {
        return NextResponse.json(
            { error: "Generator and creator wallet are required." },
            { status: 400 },
        );
    }
    if (!announcement) {
        return NextResponse.json({ error: "Aleatory's note is required." }, { status: 400 });
    }

    const splitWinners = Array.isArray(body.splitWinners)
        ? body.splitWinners.filter(
              (w): w is { generator: string; wallet: string } =>
                  typeof w === "object" &&
                  w !== null &&
                  typeof (w as { generator?: unknown }).generator === "string" &&
                  typeof (w as { wallet?: unknown }).wallet === "string",
          )
        : undefined;

    const beforeAll = await getAllPicks();
    const before = beforeAll[schedule.id] ?? null;
    const pick = {
        generator,
        wallet,
        announcement,
        publishedAt: new Date().toISOString(),
        ...(splitWinners && splitWinners.length > 1 ? { splitWinners } : {}),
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
}
