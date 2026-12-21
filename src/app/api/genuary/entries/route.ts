import { NextResponse } from "next/server";
import { getGenuaryEntryDays } from "@/lib/genuary-chain";

export const dynamic = "force-dynamic";

/** Generator address to Genuary day, for the entry badge on cards in client feeds. */
export async function GET() {
    const days = await getGenuaryEntryDays();
    return NextResponse.json(
        { days: Object.fromEntries(days) },
        { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } },
    );
}
