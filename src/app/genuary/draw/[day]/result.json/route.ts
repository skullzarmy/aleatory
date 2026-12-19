import { NextResponse } from "next/server";
import { GENUARY_DAYS } from "@/lib/genuary";
import { getDrawResult, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ day: string }> }) {
    const { day: raw } = await params;
    if (!/^\d{1,2}$/.test(raw)) {
        return NextResponse.json({ error: "Invalid day" }, { status: 400 });
    }
    const day = Number.parseInt(raw, 10);
    if (day < 1 || day > GENUARY_DAYS) {
        return NextResponse.json({ error: "Invalid day" }, { status: 400 });
    }

    const { data: result } = await safePublicRead(
        `draw:result:${day}`,
        () => getDrawResult(day),
        null,
    );
    if (!result) {
        return NextResponse.json({ error: "Day is not closed yet" }, { status: 404 });
    }

    return NextResponse.json(result);
}
