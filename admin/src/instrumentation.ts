/**
 * Next.js server startup hook for the admin console: enforces Upstash Redis
 * and `ADMIN_SESSION_SECRET` in production and deploy-preview environments.
 */
export async function register() {
    if (process.env.NEXT_RUNTIME !== "nodejs") return;
    const { assertRedisConfigured } = await import("@/lib/genuary-store");
    const { assertAdminSessionSecret } = await import("@/lib/auth");
    assertRedisConfigured();
    assertAdminSessionSecret();
}
