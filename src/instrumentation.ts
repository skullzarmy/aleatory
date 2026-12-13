/**
 * Next.js server startup hook: validates that Upstash Redis is configured in
 * production and deploy-preview runtimes.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs") return;
    // Allow GitHub Actions non-Netlify UI/Lighthouse checks (`CI=true`, no Netlify CONTEXT)
    // to boot the static site without event-store credentials; Netlify production/deploy-preview
    // and standalone production servers always enforce Redis.
    if (process.env.CI === "true" && !process.env.CONTEXT) return;
    const { assertRedisConfigured } = await import("@/lib/genuary-store");
    assertRedisConfigured();
}
