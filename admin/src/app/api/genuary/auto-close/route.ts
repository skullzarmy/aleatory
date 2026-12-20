import { NextResponse } from "next/server";
import { withStoreGuard } from "@/lib/api-errors";
import { AUTO_CLOSE_HEADER, isAutoCloseAuthorized } from "@/lib/genuary-auto-close";
import { closeDueDays } from "@/lib/genuary-ops";

export const dynamic = "force-dynamic";

/**
 * Called by the `genuary-auto-close` scheduled function. Closes every day whose
 * cutoff has passed, through the same atomic close as the console button.
 */
export async function POST(request: Request) {
    if (!isAutoCloseAuthorized(request.headers.get(AUTO_CLOSE_HEADER))) {
        return NextResponse.json({ error: "Not authorized." }, { status: 403 });
    }
    return withStoreGuard(async () => {
        const result = await closeDueDays();
        return NextResponse.json({ ok: true, ...result });
    });
}
