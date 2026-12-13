/**
 * Next.js server startup hook: logs a clear warning when Upstash Redis is not
 * configured so the rest of the site starts normally while Genuary degrades to
 * its unavailable state.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs") return;
    const { warnIfRedisUnconfigured } = await import("@/lib/genuary-store");
    warnIfRedisUnconfigured();
}
