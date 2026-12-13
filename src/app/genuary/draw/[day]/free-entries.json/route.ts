import { NextResponse } from "next/server";
import { GENUARY_DAYS } from "@/lib/genuary";
import { getDayFreeEntries } from "@/lib/genuary-store";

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

    const data = await getDayFreeEntries(day);
    if (!data.closedAt) {
        return NextResponse.json({ error: "Day is not closed yet" }, { status: 404 });
    }

    // Addresses only: work URLs and submission details stay private to admin.
    const addresses = [...new Set(data.entries.map((e) => e.address))].sort();
    return NextResponse.json(
        {
            day,
            closedAt: data.closedAt,
            addresses,
        },
        {
            headers: {
                "Cache-Control": "public, max-age=300, s-maxage=3600",
            },
        },
    );
}
