import { NextResponse } from "next/server";
import { getEffectiveBlocklistEntries, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET() {
    const { data } = await safePublicRead(
        "blocklist:effective",
        () => getEffectiveBlocklistEntries(),
        [],
    );
    return NextResponse.json(data);
}
