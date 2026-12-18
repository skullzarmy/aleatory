import { NextResponse } from "next/server";
import { STORE_UNAVAILABLE_MESSAGE, StoreUnavailableError } from "./genuary-store";

/**
 * Wraps an admin API route handler so any `StoreUnavailableError` stops the
 * operation and returns a 503 with the exact store-unavailable message.
 */
export async function withStoreGuard(fn: () => Promise<NextResponse>): Promise<NextResponse> {
    try {
        return await fn();
    } catch (err) {
        if (err instanceof StoreUnavailableError) {
            return NextResponse.json({ error: STORE_UNAVAILABLE_MESSAGE }, { status: 503 });
        }
        throw err;
    }
}
