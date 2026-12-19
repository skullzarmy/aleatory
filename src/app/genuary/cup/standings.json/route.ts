import { NextResponse } from "next/server";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { isCupVisible } from "@/lib/genuary-cup-visibility";

export const dynamic = "force-dynamic";

export async function GET() {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { data, finalResult, degraded } = await getCachedCupStandings();
    return NextResponse.json(
        {
            ...data,
            finalized: Boolean(finalResult),
            degraded,
        },
        {
            headers: {
                "Cache-Control": "public, max-age=0, must-revalidate",
            },
        },
    );
}
