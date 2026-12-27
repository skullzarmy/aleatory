import { after } from "next/server";

/** Keeps the invocation open until work the response did not wait for has settled. */
export function finishAfterResponse(work: Promise<unknown>): void {
    try {
        after(() => work.catch(() => {}));
    } catch {
        // Outside a request scope, as in tests. The promise still runs.
    }
}
