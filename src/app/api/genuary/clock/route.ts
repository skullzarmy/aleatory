import { NextResponse } from "next/server";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

/**
 * Uncached server clock for Genuary client components so rehearsal deploys
 * share the rehearsal window and clock offset while production returns the
 * real January 2027 window and current UTC time.
 */
export async function GET() {
    const windowStartIso = getGenuaryWindowStartIso();
    const nowIso = getGenuaryNow().toISOString();
    return NextResponse.json(
        { windowStartIso, nowIso },
        {
            headers: {
                "Cache-Control": "no-store",
            },
        },
    );
}
