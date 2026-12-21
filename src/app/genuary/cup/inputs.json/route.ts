import { NextResponse } from "next/server";
import { computeCupInputsHash } from "@/lib/genuary-cup-core.mjs";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { getCupConsoleInputs, getCupFinalResult, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET() {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    // Once the Final Count is frozen, serve the inputs frozen with it, so the
    // public script reproduces the published result after any later edit.
    const { data: inputs, degraded } = await safePublicRead(
        "cup:inputs-json",
        async () => (await getCupFinalResult())?.inputs ?? getCupConsoleInputs(),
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
