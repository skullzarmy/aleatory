/**
 * Closes each Genuary day on its own. Every day's cutoff is 00:00 UTC (4 PM
 * PT), so this runs every 2 minutes from 00:00 to 03:58 UTC: the first runs
 * wait out the cutoff block settling, the rest retry anything that failed.
 * A day still open after that is closed by the next night's run, in order.
 *
 * The close itself lives in the console's `/api/genuary/auto-close` route
 * (`closeDueDays` -> `executeAtomicCloseDay`), the same code as the Close day
 * button, so a manual close and this job never double-close a day.
 */
import { createHmac } from "node:crypto";

export const config = { schedule: "*/2 0-3 * * *" };

export default async () => {
    const base = process.env.URL;
    const secret = process.env.ADMIN_SESSION_SECRET?.trim();
    if (!base || !secret) {
        console.error("genuary-auto-close: URL or ADMIN_SESSION_SECRET is not set");
        return new Response("not configured", { status: 500 });
    }
    const key = createHmac("sha256", secret).update("genuary-auto-close").digest("hex");
    const res = await fetch(new URL("/api/genuary/auto-close", base), {
        method: "POST",
        headers: { "x-genuary-auto-close": key },
    });
    const body = await res.text();
    console.log(`genuary-auto-close: ${res.status} ${body}`);
    return new Response(body, { status: res.status });
};
