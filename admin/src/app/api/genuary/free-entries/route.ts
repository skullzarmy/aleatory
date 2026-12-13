import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/auth";
import { appendAuditLog, getAllFreeEntries, saveDayFreeEntries } from "@/lib/genuary-store";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    const session = await getSessionFromCookies();
    if (!session || session.role !== "admin") {
        return NextResponse.json({ error: "Admin session required." }, { status: 403 });
    }

    let body: { address?: unknown; day?: unknown; workUrl?: unknown; receivedAt?: unknown };
    try {
        body = (await request.json()) as typeof body;
    } catch {
        return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }

    const address = typeof body.address === "string" ? body.address.trim() : "";
    const day = Number(body.day);
    const workUrl = typeof body.workUrl === "string" ? body.workUrl.trim() : "";
    const receivedAt = typeof body.receivedAt === "string" ? body.receivedAt.trim() : "";

    if (!isTezosWalletAddress(address)) {
        return NextResponse.json(
            { error: "Wallet address must be a valid tz1, tz2, tz3, or tz4 address." },
            { status: 400 },
        );
    }
    if (!Number.isInteger(day) || day < 1 || day > 31) {
        return NextResponse.json({ error: "Day must be 1 to 31." }, { status: 400 });
    }
    if (!workUrl || !/^https?:\/\//i.test(workUrl)) {
        return NextResponse.json({ error: "Link to work must be a valid URL." }, { status: 400 });
    }
    if (!receivedAt || !Number.isFinite(Date.parse(receivedAt))) {
        return NextResponse.json(
            { error: "Received (UTC) must be a valid timestamp." },
            { status: 400 },
        );
    }

    const all = await getAllFreeEntries();
    const current = all[day] ?? { entries: [] };
    if (current.closedAt) {
        return NextResponse.json({ error: `Day ${day} is already closed.` }, { status: 409 });
    }
    if (current.entries.some((e) => e.address === address)) {
        return NextResponse.json({ error: `Already entered for Day ${day}` }, { status: 409 });
    }

    const added = { address, workUrl, receivedAt: new Date(Date.parse(receivedAt)).toISOString() };
    const next = { ...current, entries: [...current.entries, added] };
    await saveDayFreeEntries(day, next);

    await appendAuditLog({
        actor: session.address,
        action: "free-entry.add",
        target: `Day ${day}`,
        before: current,
        after: next,
    });

    return NextResponse.json({ ok: true, day, entry: added });
}

export async function DELETE(request: Request) {
    const session = await getSessionFromCookies();
    if (!session || session.role !== "admin") {
        return NextResponse.json({ error: "Admin session required." }, { status: 403 });
    }

    let body: { address?: unknown; day?: unknown };
    try {
        body = (await request.json()) as typeof body;
    } catch {
        return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
    }

    const address = typeof body.address === "string" ? body.address.trim() : "";
    const day = Number(body.day);
    if (!Number.isInteger(day) || day < 1 || day > 31 || !address) {
        return NextResponse.json({ error: "Valid day and address are required." }, { status: 400 });
    }

    const all = await getAllFreeEntries();
    const current = all[day] ?? { entries: [] };
    if (current.closedAt) {
        return NextResponse.json(
            { error: `Day ${day} is closed; entries are locked.` },
            { status: 409 },
        );
    }

    const next = {
        ...current,
        entries: current.entries.filter((e) => e.address !== address),
    };
    await saveDayFreeEntries(day, next);

    await appendAuditLog({
        actor: session.address,
        action: "free-entry.remove",
        target: `Day ${day}`,
        before: current,
        after: next,
    });

    return NextResponse.json({ ok: true });
}
