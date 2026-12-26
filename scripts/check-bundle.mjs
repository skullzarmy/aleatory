/**
 * Checks the client JS of the built landing routes (`/`, `/genuary`,
 * `/genuary/cup` and the shared stamp card and Wrapped pages) against the
 * 130 KB gzipped budget and ensures wallet/chain SDKs (octez.connect, Taquito,
 * Upstash Redis), the lazy IsolateFrame and the browser copy of Node's crypto
 * stay out of what they load first.
 *
 * Run after `npm run build`: node scripts/check-bundle.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";

const MAX_ROUTE_GZIP_KB = 130;
const ROUTES = [
    { name: "Home (/)", page: "page" },
    { name: "Genuary (/genuary)", page: "genuary/page" },
    { name: "Collector's Cup (/genuary/cup)", page: "genuary/cup/page" },
    { name: "Stamp card (/genuary/stamps/…)", page: "genuary/stamps/[address]/page" },
    { name: "Wrapped (/genuary/wrapped/…)", page: "genuary/wrapped/[address]/page" },
];
const manifestPath = (page) =>
    join(process.cwd(), `.next/server/app/${page}_client-reference-manifest.js`);
const buildManifestPath = join(process.cwd(), ".next/build-manifest.json");

if (ROUTES.some(({ page }) => !existsSync(manifestPath(page))) || !existsSync(buildManifestPath)) {
    console.error("Missing .next build manifests. Run `npm run build` first.");
    process.exit(1);
}

const buildManifest = JSON.parse(readFileSync(buildManifestPath, "utf8"));
const rootFiles = new Set((buildManifest.rootMainFiles ?? []).map((f) => basename(f)));

const FORBIDDEN_MARKERS = [
    {
        name: "octez.connect SDK",
        pattern: /octez\.connect|@airgap\/beacon|walletconnect\.com\/relay/,
    },
    { name: "Taquito", pattern: /TezosToolkit|@taquito/ },
    { name: "Upstash Redis", pattern: /@upstash\/redis|UPSTASH_REDIS/ },
    { name: "IsolateFrame", pattern: /alea:hello/ },
    { name: "Node crypto", pattern: /fromRed works only with numbers/ },
];

const chunkPath = (file) => join(process.cwd(), ".next/static/chunks", file);
const violations = [];

let frameworkGzipBytes = 0;
for (const file of rootFiles) {
    if (!existsSync(chunkPath(file))) continue;
    frameworkGzipBytes += gzipSync(readFileSync(chunkPath(file))).length;
}
const frameworkKb = frameworkGzipBytes / 1024;

for (const { name, page } of ROUTES) {
    const manifestSource = readFileSync(manifestPath(page), "utf8");
    const pageChunks = new Set([...manifestSource.matchAll(/p0\+"([^"]+\.js)"/g)].map((m) => m[1]));

    let routeGzipBytes = 0;
    for (const file of pageChunks) {
        if (rootFiles.has(file) || !existsSync(chunkPath(file))) continue;
        const raw = readFileSync(chunkPath(file));
        routeGzipBytes += gzipSync(raw).length;

        const text = raw.toString("utf8");
        for (const marker of FORBIDDEN_MARKERS) {
            if (marker.pattern.test(text)) {
                violations.push(`${name}: ${file} contains ${marker.name}`);
            }
        }
    }

    const routeKb = routeGzipBytes / 1024;
    console.log(
        `${name} bundle: ${routeKb.toFixed(1)} KB gz route/layout JS (budget <= ${MAX_ROUTE_GZIP_KB} KB gz), ${frameworkKb.toFixed(1)} KB gz Next/React runtime.`,
    );
    if (routeKb > MAX_ROUTE_GZIP_KB) {
        violations.push(
            `${name}: route/layout JS is ${routeKb.toFixed(1)} KB gz, exceeding ${MAX_ROUTE_GZIP_KB} KB gz budget.`,
        );
    }
}

if (violations.length > 0) {
    for (const v of violations) console.error(`  FAIL ${v}`);
    process.exit(1);
}

console.log(
    "  ok   Every bundle passes budget and contains no wallet/chain/isolate SDKs or Node crypto.",
);
