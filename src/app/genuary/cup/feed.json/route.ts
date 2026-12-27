import { NextResponse } from "next/server";
import { getCachedCupStandings } from "@/lib/genuary-cup-chain";
import { latestCupFeed } from "@/lib/genuary-cup-feed";
import { isCupVisible } from "@/lib/genuary-cup-visibility";

export const dynamic = "force-dynamic";

/** The latest counted collects and lead changes, for the feed on `/genuary/cup`. */
export async function GET() {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { data, degraded } = await getCachedCupStandings();
    return NextResponse.json({ items: await latestCupFeed(data), degraded });
}
