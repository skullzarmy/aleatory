/**
 * Home thoroughfare unit tests: transit-line contrast ratios, route-to-line
 * mapping, seasonal Genuary strip, /explore redirects, hero/plaza selection,
 * and returning-visitor branch resolution.
 *
 * Run: npm run test:home
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { POST as revalidatePost } from "../app/api/revalidate/route";
import { lineForPath } from "./lines";
import { setThemesPublishedForTesting } from "./genuary-themes";
import {
    HOME_COPY,
    countMintsLast24h,
    exploreRedirectUrl,
    extractHeroArtLines,
    getGenuaryStrip,
    pickHeroGenerator,
    pickPlazaGenerators,
    resolveReturningBranches,
} from "./home";
import { HERO_SHOWCASE, HERO_SHOWCASE_HTML } from "./home-hero-art";
import { emptyProgress, emptySpanProgress } from "./bridge-progress";
import { getBridgeSketch } from "./bridge-sketches";
import type { FeedPiece } from "./feed";
import type { GeneratorSummary } from "./generator";

let failures = 0;
function test(name: string, fn: () => void) {
    try {
        fn();
        console.log(`  ok   ${name}`);
    } catch (e) {
        failures++;
        console.log(`  FAIL ${name}`);
        console.log(`       ${e instanceof Error ? e.message : String(e)}`);
    }
}

const channels = (hex: string) =>
    (hex.replace("#", "").match(/../g) ?? []).map((h) => Number.parseInt(h, 16) / 255);
const linear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
function luminance(hex: string): number {
    const [r, g, b] = channels(hex).map(linear);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}
function hslToHex(h: number, s: number, l: number): string {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
        h < 60
            ? [c, x, 0]
            : h < 120
              ? [x, c, 0]
              : h < 180
                ? [0, c, x]
                : h < 240
                  ? [0, x, c]
                  : h < 300
                    ? [x, 0, c]
                    : [c, 0, x];
    const to = (v: number) =>
        Math.round((v + m) * 255)
            .toString(16)
            .padStart(2, "0");
    return `#${to(r)}${to(g)}${to(b)}`;
}

const css = readFileSync("src/app/globals.css", "utf8");

function readHslVars(varName: string): { light: string; dark: string } {
    const re = new RegExp(`${varName}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`, "g");
    const found = [...css.matchAll(re)].map((m) =>
        hslToHex(Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100),
    );
    assert.ok(found.length >= 2, `expected light and dark HSL values for ${varName}`);
    return { light: found[0], dark: found[1] };
}

function readHexVars(varName: string): { light: string; dark: string } {
    const re = new RegExp(`${varName}:\\s*(#[0-9a-fA-F]{6})`, "g");
    const found = [...css.matchAll(re)].map((m) => m[1].toLowerCase());
    assert.ok(found.length >= 2, `expected light and dark hex values for ${varName}`);
    return { light: found[0], dark: found[1] };
}

console.log("\nHome thoroughfare & transit lines\n");

test("transit line tokens meet WCAG 2.2 AA contrast (4.5:1 text, 3:1 UI) in light and dark", () => {
    const bg = readHslVars("--background");
    const cardBg = readHslVars("--card-background");
    const fg = readHslVars("--foreground");
    const mutedFg = readHslVars("--muted-foreground");

    const collect = readHexVars("--line-collect");
    const collectTint = readHexVars("--line-collect-tint");
    const collectFg = readHexVars("--line-collect-fg");
    const make = readHexVars("--line-make");
    const makeTint = readHexVars("--line-make-tint");
    const makeFg = readHexVars("--line-make-fg");

    // Primary button text on line hue (>= 4.5:1)
    assert.ok(
        contrast(collect.light, collectFg.light) >= 4.5,
        `light collect button contrast: ${contrast(collect.light, collectFg.light).toFixed(2)}`,
    );
    assert.ok(
        contrast(collect.dark, collectFg.dark) >= 4.5,
        `dark collect button contrast: ${contrast(collect.dark, collectFg.dark).toFixed(2)}`,
    );
    assert.ok(
        contrast(make.light, makeFg.light) >= 4.5,
        `light make button contrast: ${contrast(make.light, makeFg.light).toFixed(2)}`,
    );
    assert.ok(
        contrast(make.dark, makeFg.dark) >= 4.5,
        `dark make button contrast: ${contrast(make.dark, makeFg.dark).toFixed(2)}`,
    );

    // Line stripe & rail UI indicators against page and card surfaces (>= 3.0:1)
    for (const [label, hue, surface] of [
        ["light collect vs bg", collect.light, bg.light],
        ["light collect vs card", collect.light, cardBg.light],
        ["dark collect vs bg", collect.dark, bg.dark],
        ["dark collect vs card", collect.dark, cardBg.dark],
        ["light make vs bg", make.light, bg.light],
        ["light make vs card", make.light, cardBg.light],
        ["dark make vs bg", make.dark, bg.dark],
        ["dark make vs card", make.dark, cardBg.dark],
    ] as const) {
        const ratio = contrast(hue, surface);
        assert.ok(ratio >= 3.0, `${label} UI contrast ${ratio.toFixed(2)} < 3.0`);
    }

    // Foreground & muted text on tint washes (>= 4.5:1)
    for (const [label, text, tint] of [
        ["light fg on collect tint", fg.light, collectTint.light],
        ["light muted on collect tint", mutedFg.light, collectTint.light],
        ["dark fg on collect tint", fg.dark, collectTint.dark],
        ["dark muted on collect tint", mutedFg.dark, collectTint.dark],
        ["light fg on make tint", fg.light, makeTint.light],
        ["light muted on make tint", mutedFg.light, makeTint.light],
        ["dark fg on make tint", fg.dark, makeTint.dark],
        ["dark muted on make tint", mutedFg.dark, makeTint.dark],
    ] as const) {
        const ratio = contrast(text, tint);
        assert.ok(ratio >= 4.5, `${label} text contrast ${ratio.toFixed(2)} < 4.5`);
    }
});

test("lineForPath maps every route group accurately", () => {
    for (const p of [
        "/explore",
        "/generator/KT1abc",
        "/piece/KT1abc/0",
        "/market",
        "/mints",
        "/mine",
        "/offers",
        "/tezos",
        "/wallet",
        "/wallet/tz1abc",
    ]) {
        assert.equal(lineForPath(p), "collect", `expected collect for ${p}`);
    }

    for (const p of [
        "/studio",
        "/studio/new",
        "/studio/draft-1",
        "/templates",
        "/docs",
        "/docs/interface",
        "/bridge",
        "/bridge/3",
        "/bridge/glossary",
    ]) {
        assert.equal(lineForPath(p), "make", `expected make for ${p}`);
    }

    assert.equal(lineForPath("/genuary"), "genuary");
    assert.equal(lineForPath("/genuary/day-01"), "genuary");

    for (const p of ["/", "/about", "/terms", "/contracts", "/providers", ""]) {
        assert.equal(lineForPath(p), null, `expected null for ${p}`);
    }
    assert.equal(lineForPath(null), null);
});

test("getGenuaryStrip returns right copy for December, January (with/without prompt), and February", () => {
    const dec = getGenuaryStrip(new Date("2026-12-12T12:00:00Z"));
    assert.ok(dec);
    assert.equal(dec.season, "december");
    assert.equal(dec.href, "/genuary");
    assert.equal(dec.text, "Genuary 2027 on Aleatory starts January 1. See how to take part.");

    const janNoPrompt = getGenuaryStrip(new Date("2027-01-04T00:00:00Z"), {});
    assert.ok(janNoPrompt);
    assert.equal(janNoPrompt.season, "january");
    assert.equal(janNoPrompt.day, 4);
    assert.equal(janNoPrompt.text, "Genuary day 4 is live. Make something today.");

    const janPrompt = getGenuaryStrip(new Date("2027-01-04T00:00:00Z"), {
        4: "Black on black",
    });
    assert.ok(janPrompt);
    assert.equal(janPrompt.text, "Genuary day 4: Black on black. Make something today.");

    try {
        const janFromFile = getGenuaryStrip(new Date("2027-01-01T12:00:00Z"));
        assert.ok(janFromFile);
        assert.equal(
            janFromFile.text,
            "Genuary day 1: No AI could do this, and the honorary theme One color, one shape, in memory of Piero. Make something today.",
        );

        setThemesPublishedForTesting(false);
        const janHidden = getGenuaryStrip(new Date("2027-01-01T12:00:00Z"));
        assert.ok(janHidden);
        assert.equal(janHidden.text, "Genuary day 1 is live. Make something today.");
    } finally {
        setThemesPublishedForTesting(null);
    }

    assert.equal(getGenuaryStrip(new Date("2027-02-01T00:00:00Z")), null);
    assert.equal(getGenuaryStrip(new Date("2026-07-15T12:00:00Z")), null);
});

test("exploreRedirectUrl redirects legacy catalog queries to /explore", () => {
    assert.equal(exploreRedirectUrl(undefined), null);
    assert.equal(exploreRedirectUrl({}), null);
    assert.equal(exploreRedirectUrl({ sort: "minted-desc" }), "/explore?sort=minted-desc");
    assert.equal(
        exploreRedirectUrl({ sort: "price-asc", soldOut: "hide", covers: "all" }),
        "/explore?sort=price-asc&soldOut=hide&covers=all",
    );
});

test("pickHeroGenerator only returns an explicitly configured live generator", () => {
    const gens: GeneratorSummary[] = [
        {
            address: "KT1a",
            name: "Alpha",
            coverUrl: "https://example.com/a.png",
            coverOk: true,
            minted: 50,
            editionSize: 100,
            firstActivity: "2026-10-01T00:00:00Z",
            paused: false,
            sealed: true,
        },
        {
            address: "KT1paused",
            name: "Paused",
            coverUrl: "https://example.com/p.png",
            coverOk: true,
            minted: 99,
            editionSize: 100,
            firstActivity: "2026-12-10T00:00:00Z",
            paused: true,
            sealed: true,
        },
    ];

    // Empty config returns null so the home hero runs Aleatory's own showcase piece.
    assert.equal(pickHeroGenerator(gens, ""), null);
    assert.equal(pickHeroGenerator(gens, "KT1a")?.address, "KT1a");
    assert.equal(pickHeroGenerator(gens, "KT1paused"), null);
    assert.equal(pickHeroGenerator(gens, "KT1missing"), null);
});

test("Aleatory showcase hero and home OG image use only Aleatory-owned generative art", () => {
    assert.ok(HERO_SHOWCASE_HTML.includes("window.$alea"), "hero showcase uses window.$alea");
    assert.ok(HERO_SHOWCASE_HTML.includes("alea.ready()"), "hero showcase calls alea.ready()");
    assert.ok(!/https?:\/\//i.test(HERO_SHOWCASE_HTML), "hero showcase has no external URLs");
    assert.equal(HERO_SHOWCASE.coverPath, "/home/meridian-cover.png");

    const ogSrc = readFileSync("src/app/opengraph-image.tsx", "utf8");
    assert.ok(
        !ogSrc.includes("fetchRecentFeed"),
        "home OG image does not fetch third-party pieces",
    );
    assert.ok(
        !ogSrc.includes("convertIpfsToGatewayUrl"),
        "home OG image does not fetch IPFS piece covers",
    );
});

test("pickPlazaGenerators keeps up to 8 newest live generators with usable covers", () => {
    const gens: GeneratorSummary[] = Array.from({ length: 12 }, (_, i) => ({
        address: `KT1g${i}`,
        name: `Gen ${i}`,
        coverUrl: i === 11 ? undefined : `https://example.com/${i}.png`,
        coverOk: i !== 10,
        minted: i,
        editionSize: 50,
        firstActivity: `2026-12-${String(i + 1).padStart(2, "0")}T00:00:00Z`,
        paused: i === 9,
        sealed: true,
    }));

    const plaza = pickPlazaGenerators(gens, 8);
    assert.equal(plaza.length, 8);
    // 11 has no cover, 10 has coverOk=false, 9 is paused -> newest valid is KT1g8 down to KT1g1
    assert.equal(plaza[0].address, "KT1g8");
    assert.equal(plaza[7].address, "KT1g1");
});

test("countMintsLast24h counts only pieces minted within 24 hours", () => {
    const now = Date.parse("2026-12-12T12:00:00Z");
    const pieces: FeedPiece[] = [
        {
            key: "1",
            contract: "KT1a",
            tokenId: "1",
            name: "A",
            generatorName: "A",
            mintedAt: "2026-12-12T06:00:00Z",
            pending: false,
        },
        {
            key: "2",
            contract: "KT1a",
            tokenId: "2",
            name: "B",
            generatorName: "A",
            mintedAt: "2026-12-11T13:00:00Z",
            pending: false,
        },
        {
            key: "3",
            contract: "KT1a",
            tokenId: "3",
            name: "C",
            generatorName: "A",
            mintedAt: "2026-12-10T12:00:00Z",
            pending: false,
        },
    ];
    assert.equal(countMintsLast24h(pieces, now), 2);
});

test("extractHeroArtLines extracts first 10 art lines from Bridge sketch and standard HTML", () => {
    const bridgeLines = extractHeroArtLines(getBridgeSketch(3).reference, 10);
    assert.equal(bridgeLines.length, 10);
    assert.ok(bridgeLines.some((l) => l.includes('const background = "#f2efe8"')));

    const customHtml = `<!doctype html><html><body><script>\n  const n = 42;\n  console.log(n);\n</script></body></html>`;
    const customLines = extractHeroArtLines(customHtml, 10);
    assert.equal(customLines[0], "const n = 42;");
    assert.equal(customLines[1], "console.log(n);");
});

test("resolveReturningBranches adapts labels and hrefs for drafts, Bridge, and wallet", () => {
    const fresh = resolveReturningBranches({});
    assert.deepEqual(fresh.collectPrimary, { label: "Browse generators", href: "/explore" });
    assert.deepEqual(fresh.collectSecondary, { label: "New to Tezos? Start here", href: "/tezos" });
    assert.deepEqual(fresh.makePrimary, { label: "Open Studio", href: "/studio" });
    assert.deepEqual(fresh.makeSecondary, {
        label: "New to code? Take the Bridge",
        href: "/bridge",
    });

    // Returning with Studio draft + Bridge in progress + connected wallet
    const inProgress = emptyProgress();
    inProgress.spans[1] = { ...emptySpanProgress(), skipped: true };
    const returning = resolveReturningBranches({
        latestDraft: { id: "draft-42", name: "Solar Drift" },
        bridgeProgress: inProgress,
        walletAddress: "tz1TestWallet123",
    });
    assert.deepEqual(returning.collectSecondary, { label: "Your pieces", href: "/mine" });
    assert.deepEqual(returning.makePrimary, {
        label: "Continue Solar Drift",
        href: "/studio/draft-42",
    });
    assert.deepEqual(returning.makeSecondary, {
        label: "Continue the Bridge, step 2",
        href: "/bridge/2",
    });

    // Bridge finished -> Starter kits
    const finished = emptyProgress();
    for (let i = 1; i <= 8; i++) {
        finished.spans[i] = { ...emptySpanProgress(), skipped: true };
    }
    const afterBridge = resolveReturningBranches({ bridgeProgress: finished });
    assert.deepEqual(afterBridge.makeSecondary, { label: "Starter kits", href: "/templates" });
});

test("home copy contains no em dashes and uses current headline in title and OG alt", () => {
    assert.ok(!JSON.stringify(HOME_COPY).includes("—"), "unexpected em dash in HOME_COPY");
    assert.equal(HOME_COPY.hero.headline, "Art written in code. Drawn by chance.");
    assert.equal(HOME_COPY.meta.title, "Aleatory: Art written in code. Drawn by chance.");
    assert.equal(
        HOME_COPY.meta.ogAlt,
        "Nine generative artworks from Aleatory, with the words Art written in code. Drawn by chance.",
    );
});

async function runAsyncTests() {
    const prevToken = process.env.REVALIDATE_TOKEN;
    const prevSiteId = process.env.NETLIFY_SITE_ID;
    const prevPurgeToken = process.env.NETLIFY_PURGE_TOKEN;
    try {
        process.env.REVALIDATE_TOKEN = "test-secret-token-123";
        delete process.env.NETLIFY_SITE_ID;
        delete process.env.NETLIFY_PURGE_TOKEN;

        // Missing header -> 401
        const noAuth = await revalidatePost(
            new Request("http://localhost/api/revalidate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tags: ["catalog"] }),
            }),
        );
        assert.equal(noAuth.status, 401, "expected 401 without Authorization Bearer header");

        // Wrong header -> 401
        const badAuth = await revalidatePost(
            new Request("http://localhost/api/revalidate", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer wrong-token",
                },
                body: JSON.stringify({ tags: ["catalog"] }),
            }),
        );
        assert.equal(badAuth.status, 401, "expected 401 with invalid Bearer token");

        // Valid header + valid tags without Netlify config -> 200 with edgePurged: false and note
        const okRes = await revalidatePost(
            new Request("http://localhost/api/revalidate", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: "Bearer test-secret-token-123",
                },
                body: JSON.stringify({ tags: ["catalog", "home"] }),
            }),
        );
        assert.equal(okRes.status, 200, "expected 200 with valid Authorization Bearer header");
        const okJson = (await okRes.json()) as {
            purged: boolean;
            tags: string[];
            edgePurged: boolean;
            note?: string;
        };
        assert.equal(okJson.purged, true);
        assert.equal(okJson.edgePurged, false);
        assert.ok(typeof okJson.note === "string" && okJson.note.length > 0);
        assert.deepEqual(okJson.tags, ["catalog", "home"]);
        console.log(
            "  ok   POST /api/revalidate rejects unauthorized requests with 401 and purges valid tags",
        );
    } catch (e) {
        failures++;
        console.log("  FAIL POST /api/revalidate authorization and tag purge");
        console.log(`       ${e instanceof Error ? e.message : String(e)}`);
    } finally {
        if (prevToken === undefined) delete process.env.REVALIDATE_TOKEN;
        else process.env.REVALIDATE_TOKEN = prevToken;
        if (prevSiteId === undefined) delete process.env.NETLIFY_SITE_ID;
        else process.env.NETLIFY_SITE_ID = prevSiteId;
        if (prevPurgeToken === undefined) delete process.env.NETLIFY_PURGE_TOKEN;
        else process.env.NETLIFY_PURGE_TOKEN = prevPurgeToken;
    }

    console.log(failures === 0 ? "\nAll home checks passed.\n" : `\n${failures} failure(s).\n`);
    process.exit(failures === 0 ? 0 : 1);
}

void runAsyncTests();
