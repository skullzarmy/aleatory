import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { AUTO_CLOSE_HEADER, isAutoCloseAuthorized } from "@/lib/genuary-auto-close";
import {
    closeDueDays,
    finalizeCupWhenDue,
    publishDuePicks,
    recheckConfirmingPayouts,
} from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

async function settle<T>(step: () => Promise<T>): Promise<T | { error: string }> {
    try {
        return await step();
    } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
    }
}

/**
 * Called by the `genuary-auto-close` scheduled function. Closes every day whose
 * cutoff has passed, through the same atomic close as the console button, then
 * publishes any pick whose voting has closed, freezes the Collector's Cup Final
 * Count once January's end block is final, and re-checks payouts waiting on
 * the chain. Each step runs on its own, so one waiting never holds the others.
 */
export async function POST(request: Request) {
    if (!isAutoCloseAuthorized(request.headers.get(AUTO_CLOSE_HEADER))) {
        return NextResponse.json({ error: "Not authorized." }, { status: 403 });
    }
    return withStoreGuard(async () => {
        const result = await closeDueDays();
        const [picks, cup, payouts] = await Promise.all([
            settle(() => publishDuePicks()),
            settle(() => finalizeCupWhenDue()),
            settle(() => recheckConfirmingPayouts()),
        ]);
        return NextResponse.json({ ok: true, ...result, picks, cup, payouts });
    });
}
