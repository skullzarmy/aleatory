/**
 * Checks the built `/` route client JS bundle against the 130 KB gzipped budget
 * and ensures wallet/chain SDKs (octez.connect, Taquito, Upstash Redis) and
 * the lazy IsolateFrame stay out of the home initial bundle.
 *
 * Run after `npm run build`: node scripts/check-bundle.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gzipSync } from "node:zlib";

const MAX_ROUTE_GZIP_KB = 130;
const manifestPath = join(process.cwd(), ".next/server/app/page_client-reference-manifest.js");
const buildManifestPath = join(process.cwd(), ".next/build-manifest.json");

if (!existsSync(manifestPath) || !existsSync(buildManifestPath)) {
    console.error("Missing .next build manifests. Run `npm run build` first.");
    process.exit(1);
}

const manifestSource = readFileSync(manifestPath, "utf8");
const buildManifest = JSON.parse(readFileSync(buildManifestPath, "utf8"));
const rootFiles = new Set((buildManifest.rootMainFiles ?? []).map((f) => basename(f)));

const pageChunkMatches = [
    ...new Set([...manifestSource.matchAll(/p0\+"([^"]+\.js)"/g)].map((m) => m[1])),
];

const FORBIDDEN_MARKERS = [
    {
        name: "octez.connect SDK",
        pattern: /octez\.connect|@airgap\/beacon|walletconnect\.com\/relay/,
    },
    { name: "Taquito", pattern: /TezosToolkit|@taquito/ },
    { name: "Upstash Redis", pattern: /@upstash\/redis|UPSTASH_REDIS/ },
    { name: "IsolateFrame", pattern: /alea:hello/ },
];

let routeGzipBytes = 0;
let frameworkGzipBytes = 0;
const violations = [];

for (const file of pageChunkMatches) {
    if (rootFiles.has(file)) continue;
    const full = join(process.cwd(), ".next/static/chunks", file);
    if (!existsSync(full)) continue;
    const raw = readFileSync(full);
    const gz = gzipSync(raw).length;
    routeGzipBytes += gz;

    const text = raw.toString("utf8");
    for (const marker of FORBIDDEN_MARKERS) {
        if (marker.pattern.test(text)) {
            violations.push(`${file} contains ${marker.name}`);
        }
    }
}

for (const file of rootFiles) {
    const full = join(process.cwd(), ".next/static/chunks", file);
    if (!existsSync(full)) continue;
    frameworkGzipBytes += gzipSync(readFileSync(full)).length;
}

const routeKb = routeGzipBytes / 1024;
const frameworkKb = frameworkGzipBytes / 1024;

console.log(
    `Home (/) bundle: ${routeKb.toFixed(1)} KB gz route/layout JS (budget <= ${MAX_ROUTE_GZIP_KB} KB gz), ${frameworkKb.toFixed(1)} KB gz Next/React runtime.`,
);

if (routeKb > MAX_ROUTE_GZIP_KB) {
    violations.push(
        `Route/layout JS is ${routeKb.toFixed(1)} KB gz, exceeding ${MAX_ROUTE_GZIP_KB} KB gz budget.`,
    );
}

if (violations.length > 0) {
    for (const v of violations) console.error(`  FAIL ${v}`);
    process.exit(1);
}

console.log("  ok   Home bundle passes budget and contains no wallet/chain/isolate SDKs.");
