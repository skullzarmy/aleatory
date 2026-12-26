import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { getSessionFromCookies } from "@/lib/auth";
import {
    addJuror,
    appendAuditLog,
    getJurorEntries,
    getJurors,
    removeJuror,
    revalidatePublicGenuary,
} from "@/lib/genuary-store";
import { JUROR_NAMES } from "@/lib/config";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { address?: unknown; name?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const address = typeof body.address === "string" ? body.address.trim() : "";
        if (!isTezosWalletAddress(address)) {
            return NextResponse.json(
                { error: "Juror address must be a valid tz1, tz2, tz3, or tz4 wallet." },
                { status: 400 },
            );
        }

        const name = JUROR_NAMES.find((n) => n === body.name);
        if (!name) {
            return NextResponse.json({ error: "Choose which juror this is." }, { status: 400 });
        }

        const before = await getJurors();
        if (before.includes(address)) {
            return NextResponse.json({ error: "Address is already a juror." }, { status: 409 });
        }
        await addJuror(address, undefined, name);
        const [after, jurorEntries] = await Promise.all([getJurors(), getJurorEntries()]);

        await appendAuditLog({
            actor: session.address,
            action: "juror.add",
            target: address,
            before,
            after: { jurors: after, entry: jurorEntries[address] ?? null },
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, jurors: after, jurorEntries });
    });
}

export async function DELETE(request: Request) {
    return withStoreGuard(async () => {
        const session = await getSessionFromCookies();
        if (!session || session.role !== "admin") {
            return NextResponse.json({ error: "Admin session required." }, { status: 403 });
        }

        let body: { address?: unknown; reason?: unknown };
        try {
            body = (await request.json()) as typeof body;
        } catch {
            return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
        }

        const address = typeof body.address === "string" ? body.address.trim() : "";
        const reason =
            typeof body.reason === "string" && body.reason.trim()
                ? body.reason.trim()
                : "Removed as juror";
        const before = await getJurors();
        await removeJuror(address, reason);
        const [after, jurorEntries] = await Promise.all([getJurors(), getJurorEntries()]);

        await appendAuditLog({
            actor: session.address,
            action: "juror.remove",
            target: address,
            before,
            after: { jurors: after, entry: jurorEntries[address] ?? null, reason },
        });
        await revalidatePublicGenuary();

        return NextResponse.json({ ok: true, jurors: after, jurorEntries });
    });
}
