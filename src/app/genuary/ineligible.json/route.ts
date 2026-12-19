import { NextResponse } from "next/server";
import { getEffectiveIneligibleEntries, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET() {
    const { data } = await safePublicRead(
        "ineligible:effective",
        () => getEffectiveIneligibleEntries(),
        [],
    );
    return NextResponse.json(data);
}
