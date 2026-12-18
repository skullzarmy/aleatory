import { NextResponse } from "next/server";
import { computeCupInputsHash } from "@/lib/genuary-cup-core.mjs";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { getCupConsoleInputs, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET() {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const { data: inputs, degraded } = await safePublicRead(
        "cup:inputs-json",
        () => getCupConsoleInputs(),
        {
            blocklist: [],
            genuaryIneligible: [],
            cupIneligible: [],
            links: [],
            disqualified: [],
            excluded: [],
        },
    );
    return NextResponse.json(
        {
            inputsHash: computeCupInputsHash(inputs),
            ...inputs,
            degraded,
        },
        {
            headers: {
                "Cache-Control": "public, max-age=0, must-revalidate",
            },
        },
    );
}
