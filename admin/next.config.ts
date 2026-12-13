import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const adminDir = dirname(fileURLToPath(import.meta.url));
const isDev = process.env.NODE_ENV !== "production";

const TZKT = ["https://api.tzkt.io", "https://api.shadownet.tzkt.io", "https://rpc.tzkt.io"];

/**
 * No images, fonts or embeds here, so anything that is not a chain endpoint or
 * a wallet relay is denied outright.
 */
function csp(): string {
    return [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: https://aleatory.art https://shadownet.aleatory.art https://ipfs.fileship.xyz",
        "font-src 'self' data:",
        [
            "connect-src 'self'",
            ...TZKT,
            "https://*.octez.io",
            "wss://*.octez.io",
            "https://*.walletbeacon.io",
            "wss://*.walletbeacon.io",
            "wss://relay.walletconnect.com",
            "wss://relay.walletconnect.org",
            "https://relay.walletconnect.com",
            "https://relay.walletconnect.org",
            "https://cdn.jsdelivr.net/gh/trilitech/octez.connect-wallet-list@latest/dist/",
            ...(isDev ? ["ws://localhost:*", "http://localhost:*"] : []),
        ].join(" "),
        // WalletConnect's origin-verification iframe, which wallets load to
        // attest which site is asking. Refusing it makes a connection request
        // read as unverified in the wallet.
        "frame-src https://verify.walletconnect.org https://verify.walletconnect.com",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "object-src 'none'",
    ].join("; ");
}

const nextConfig: NextConfig = {
    // Netlify exposes CONTEXT and REVIEW_ID only during the build; inline them
    // so server routes and layouts read the same deploy context at request time.
    env: {
        GENUARY_DEPLOY_CONTEXT: process.env.CONTEXT ?? "",
        GENUARY_REVIEW_ID: process.env.REVIEW_ID ?? "",
    },
    agentRules: false,
    turbopack: {
        root: adminDir,
    },
    async headers() {
        return [
            {
                source: "/:path*",
                headers: [
                    { key: "Content-Security-Policy", value: csp() },
                    { key: "Referrer-Policy", value: "no-referrer" },
                    { key: "X-Content-Type-Options", value: "nosniff" },
                    { key: "X-Frame-Options", value: "DENY" },
                    // Keeps the console out of search results.
                    { key: "X-Robots-Tag", value: "noindex, nofollow" },
                ],
            },
        ];
    },
};

export default nextConfig;
