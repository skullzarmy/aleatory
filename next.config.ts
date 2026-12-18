import type { NextConfig } from "next";

/**
 * NEXT_PUBLIC_ISOLATE_ORIGIN is set in the Netlify UI with one value shared
 * across every deploy context, so a deploy preview's build otherwise inlines
 * the production isolate's origin, which refuses to frame it. Netlify
 * injects CONTEXT and REVIEW_ID into this build already; overwriting the
 * variable here, before anything below reads it, lands before both this
 * file's own `frame-src` and Next's build-time inlining of
 * `NEXT_PUBLIC_ISOLATE_ORIGIN` into the client bundle (src/lib/config.ts),
 * since this module is loaded before either runs. Outside deploy-preview
 * context this is a no-op: the Netlify-set value passes through untouched.
 */
if (process.env.CONTEXT === "deploy-preview" && process.env.REVIEW_ID) {
    process.env.NEXT_PUBLIC_ISOLATE_ORIGIN = `https://deploy-preview-${process.env.REVIEW_ID}--isolated-aleatory.netlify.app`;
}

/**
 * Security headers, derived from `NEXT_PUBLIC_ISOLATE_ORIGIN`, the same
 * configuration the app reads. A static policy naming the production host would
 * block every local preview, and a policy that only holds in production is one
 * nobody tests.
 */
const ISOLATE_ORIGIN =
    process.env.NEXT_PUBLIC_ISOLATE_ORIGIN || "https://isolated.aleatory.art";

const NETWORK = process.env.NEXT_PUBLIC_TEZOS_NETWORK || "shadownet";
const isDev = process.env.NODE_ENV !== "production";

/** Chain reads. Both indexers are listed so switching network needs no redeploy. */
const CHAIN_HOSTS = [
    "https://api.tzkt.io",
    "https://api.shadownet.tzkt.io",
    "https://rpc.tzkt.io",
];

/**
 * Name resolution. See src/lib/identity.ts.
 *
 * Blocking this is invisible: the fetch fails, every address falls back to its
 * truncated form, and nothing announces that names were ever meant to be here.
 */
const NAME_RESOLVER = new URL(
    process.env.NEXT_PUBLIC_HACKTEZ_API || "https://hacktez.com",
).origin;

/**
 * Profile pictures. See src/lib/identity.ts.
 *
 * The resolver serves hackatars, and objkt serves the logo on a profile we fall
 * back to. Neither failure is loud: a blocked avatar renders as the initial,
 * which looks like a deliberate design.
 */
const AVATAR_HOSTS = [NAME_RESOLVER, "https://assets.objkt.media"];

/**
 * Gateways an image may be loaded from.
 *
 * The configured one is included by origin, so changing the gateway does not
 * silently leave every image blocked by a policy that still names the old one.
 * The rest are fallbacks a piece minted earlier may still point at.
 */
const IPFS_GATEWAY =
    process.env.NEXT_PUBLIC_IPFS_GATEWAY || "https://ipfs.fileship.xyz";

const IPFS_HOSTS = [
    ...new Set([
        new URL(IPFS_GATEWAY).origin,
        "https://gateway.pinata.cloud",
        "https://ipfs.fileship.xyz",
        "https://ipfs.io",
        "https://cloudflare-ipfs.com",
    ]),
];

function csp(): string {
    return [
        "default-src 'self'",
        // Next injects inline bootstrap script; dev additionally evaluates.
        // Cloudflare injects its analytics beacon at the edge, so the script it
        // inserts has to be allowed here or it is blocked in the browser and
        // collects nothing, with no error anywhere either of us would look.
        `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com${isDev ? " 'unsafe-eval'" : ""}`,
        "style-src 'self' 'unsafe-inline'",
        `img-src 'self' data: blob: ${[...IPFS_HOSTS, ...AVATAR_HOSTS].join(" ")}`,
        "font-src 'self' data: https://fonts.gstatic.com",
        // The dependency proxy keeps this 'self': the studio never reaches a
        // CDN directly, /api/dep does it server-side. See src/app/api/dep.
        [
            "connect-src 'self'",
            ...CHAIN_HOSTS,
            NAME_RESOLVER,
            // objkt's indexer, the profile fallback.
            "https://data.objkt.com",
            // Beacon's relay servers. Both octez.io (default in the current SDK)
            // and walletbeacon.io are allowed so wallets pairing over either
            // host succeed. Blocking these does not fail visibly as a CSP error
            // to a user: the SDK reports "No server responded" and the connect
            // dialog simply gives up.
            "https://*.octez.io",
            "wss://*.octez.io",
            "https://*.walletbeacon.io",
            "wss://*.walletbeacon.io",
            // WalletConnect's relay, which the same SDK dials for wallets that
            // pair over it — `frame-src` already admits their verify frame, and
            // this is the socket the pairing itself runs on. Without it the
            // wallet dialog waits and then reports "The connection timed out"
            // and "Failed to publish custom payload", which name nothing an
            // artist could act on and read as the site being broken.
            "wss://relay.walletconnect.com",
            "wss://relay.walletconnect.org",
            "https://relay.walletconnect.com",
            "https://relay.walletconnect.org",
            // The wallet list: which wallets the connect dialog offers, and
            // the deep links behind them. The SDK ships a bundled copy and
            // fetches this to pick up wallets added since our pinned release,
            // falling back to the bundle on any failure. Restricted to that
            // one repository path rather than the CDN, so this does not also
            // open jsDelivr's entire npm mirror to the page.
            "https://cdn.jsdelivr.net/gh/trilitech/octez.connect-wallet-list@latest/dist/",
            // Where the beacon reports to, which is a different host from the
            // one it loads from.
            "https://cloudflareinsights.com",
            // Dev servers move ports and HMR needs a socket back.
            ...(isDev ? ["ws://localhost:*", "http://localhost:*"] : []),
        ].join(" "),
        // Generator code runs on the provider's render host and nowhere else.
        // The isolate, and WalletConnect's origin-verification iframe. Wallets
        // load the second to attest which site is asking, and refusing it makes
        // a connection request read as unverified in the wallet, or time out.
        // It is an iframe from their own infrastructure and gets no access to
        // this page; frame-src grants embedding, not reach.
        `frame-src ${ISOLATE_ORIGIN} https://collekt.fafolab.xyz https://isolated.aleatory.art https://*.netlify.app https://app.netlify.com https://verify.walletconnect.org https://verify.walletconnect.com${
            isDev ? " http://localhost:*" : ""
        }`,
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "object-src 'none'",
        "form-action 'self'",
    ].join("; ");
}

const config: NextConfig = {
    /**
     * Netlify exposes CONTEXT and REVIEW_ID only at build time, not inside
     * serverless functions. Inlining them here gives server routes, proxy, and
     * layouts the exact deploy context at request time.
     */
    env: {
        GENUARY_DEPLOY_CONTEXT: process.env.CONTEXT ?? "",
        GENUARY_REVIEW_ID: process.env.REVIEW_ID ?? "",
    },
    /**
     * Next writes an agent-rules block into AGENTS.md when `next dev` detects
     * a coding agent, pointing it at `node_modules/next/dist/docs/`. Ours is
     * written by hand, it is the file that says how to work in this
     * repository, and a reference into node_modules does not survive a clone,
     * which `check-refs` fails on and is right to.
     */
    agentRules: false,
    reactStrictMode: true,
    trailingSlash: false,
    images: {
        formats: ["image/avif", "image/webp"],
        localPatterns: [
            { pathname: "/api/img/**" },
            { pathname: "/bridge/**" },
            { pathname: "/home/**" },
        ],
    },
    /**
     * What collections were called before they were called generators.
     *
     * A published piece links back to the contract that made it, and those
     * links are on chain, in other people's metadata and in search results, so
     * the old paths have to keep resolving. Permanent, because the new name is.
     */
    async redirects() {
        return [
            { source: "/collections", destination: "/explore", permanent: true },
            {
                source: "/collection/:address",
                destination: "/generator/:address",
                permanent: true,
            },
            {
                source: "/",
                has: [{ type: "query", key: "sort" }],
                destination: "/explore",
                permanent: true,
            },
            {
                source: "/",
                has: [{ type: "query", key: "soldOut" }],
                destination: "/explore",
                permanent: true,
            },
            {
                source: "/",
                has: [{ type: "query", key: "covers" }],
                destination: "/explore",
                permanent: true,
            },
        ];
    },
    // Images come from IPFS gateways through plain <img>, and the hosts that
    // may be reached are set by img-src above. Adding a next/image allowlist
    // would describe a control the code does not use.
    async headers() {
        return [
            {
                source: "/:path*",
                headers: [
                    { key: "Content-Security-Policy", value: csp() },
                    { key: "X-Content-Type-Options", value: "nosniff" },
                    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
                    {
                        key: "Permissions-Policy",
                        value: "geolocation=(), microphone=(), camera=(), payment=()",
                    },
                    // Only meaningful over TLS, and setting it in dev would
                    // pin localhost to https in the browser for two years.
                    ...(isDev
                        ? []
                        : [
                              {
                                  key: "Strict-Transport-Security",
                                  value: "max-age=63072000; includeSubDomains",
                              },
                          ]),
                ],
            },
            {
                source: "/",
                headers: [
                    {
                        key: "Cache-Control",
                        value: "public, max-age=0, must-revalidate",
                    },
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=60, stale-while-revalidate=86400, durable",
                    },
                    { key: "Netlify-Cache-Tag", value: "home,catalog" },
                    { key: "Netlify-Vary", value: "query" },
                ],
            },
            {
                source: "/explore",
                headers: [
                    {
                        key: "Cache-Control",
                        value: "public, max-age=0, must-revalidate",
                    },
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=30, stale-while-revalidate=86400, durable",
                    },
                    { key: "Netlify-Cache-Tag", value: "explore,catalog" },
                    { key: "Netlify-Vary", value: "query" },
                ],
            },
            {
                source: "/mints",
                headers: [
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=30, stale-while-revalidate=300, durable",
                    },
                    { key: "Netlify-Vary", value: "query" },
                ],
            },
            {
                source: "/market",
                headers: [
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=30, stale-while-revalidate=300, durable",
                    },
                    { key: "Netlify-Vary", value: "query" },
                ],
            },
            {
                source: "/wallet/:address",
                headers: [
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=60, stale-while-revalidate=600, durable",
                    },
                ],
            },
            {
                source: "/providers",
                headers: [
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=60, stale-while-revalidate=600, durable",
                    },
                ],
            },
            {
                source: "/providers/:address",
                headers: [
                    {
                        key: "Netlify-CDN-Cache-Control",
                        value: "public, s-maxage=60, stale-while-revalidate=600, durable",
                    },
                ],
            },
        ];
    },
};

export default config;
