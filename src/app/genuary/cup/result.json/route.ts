import { NextResponse } from "next/server";
import { isCupVisible } from "@/lib/genuary-cup-visibility";
import { getAllPayouts, getCupFinalResult, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export async function GET() {
    if (!isCupVisible()) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const [finalRead, payoutsRead] = await Promise.all([
        safePublicRead("cup:result-json", () => getCupFinalResult(), null),
        safePublicRead("cup:result-payouts", () => getAllPayouts(), {}),
    ]);
    if (!finalRead.data) {
        return NextResponse.json(
            { finalized: false },
            {
                headers: {
                    "Cache-Control": "public, max-age=0, must-revalidate",
                },
            },
        );
    }
    const cupPayout = payoutsRead.data.cup;
    return NextResponse.json(
        {
            ...finalRead.data,
            payoutOpHash: cupPayout?.status === "paid" ? (cupPayout.opHash ?? null) : null,
        },
        {
            headers: {
                "Cache-Control": "public, max-age=0, must-revalidate",
            },
        },
    );
}
