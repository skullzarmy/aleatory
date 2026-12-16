/**
 * Home page time budget: a slow upstream serves the last snapshot or the
 * showcase within the budget, the live fetch still lands in the cache, and a
 * healthy upstream serves live data.
 *
 * Run: npm run test:home-data
 */
import assert from "node:assert/strict";
import { cachePeek, resetRedisClientForTesting } from "./cache";
import { buildShowcaseData, loadHomeData, type HomePageData } from "./home-data";
import type { GeneratorSummary } from "./generator";

delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

let failures = 0;
async function test(name: string, fn: () => Promise<void>) {
    resetRedisClientForTesting();
    try {
        await fn();
        console.log(`  ok   ${name}`);
    } catch (e) {
        failures++;
        console.log(`  FAIL ${name} — ${e instanceof Error ? e.message : String(e)}`);
    }
}

function snapshot(name: string): HomePageData {
    const showcase = buildShowcaseData();
    const generator = { address: "KT1Test", name } as GeneratorSummary;
    return { ...showcase, plazaGenerators: [generator], mintsToday: 3 };
}

const never = () => new Promise<HomePageData>(() => {});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function captureWarn(): { lines: string[]; restore: () => void } {
    const lines: string[] = [];
    const original = console.warn;
    console.warn = (...args: unknown[]) => {
        lines.push(args.map(String).join(" "));
    };
    return { lines, restore: () => (console.warn = original) };
}

async function timed<T>(run: () => Promise<T>): Promise<{ value: T; ms: number }> {
    const start = Date.now();
    const value = await run();
    return { value, ms: Date.now() - start };
}

async function main() {
    console.log("\nHome data budget\n");

    await test("a healthy upstream returns live data", async () => {
        const live = snapshot("live");
        const { value } = await timed(() => loadHomeData(async () => live, { budgetMs: 200 }));
        assert.equal(value, live);
    });

    await test("a hanging upstream returns the stale snapshot within the budget", async () => {
        const stored = snapshot("stored");
        await loadHomeData(async () => stored, { budgetMs: 200, cache: { l1Ms: 1 } });
        await sleep(10);

        const warn = captureWarn();
        try {
            const { value, ms } = await timed(() =>
                loadHomeData(never, { budgetMs: 100, cache: { l1Ms: 1 } }),
            );
            assert.equal(value, stored);
            assert.ok(ms < 400, `took ${ms}ms`);
            assert.equal(warn.lines.length, 1);
            assert.match(warn.lines[0], /passed 100ms.*Still waiting on:/);
        } finally {
            warn.restore();
        }
    });

    await test("a hanging upstream with a cold cache returns the showcase", async () => {
        const warn = captureWarn();
        try {
            const { value, ms } = await timed(() => loadHomeData(never, { budgetMs: 100 }));
            assert.deepEqual(value, buildShowcaseData());
            assert.ok(ms < 400, `took ${ms}ms`);
        } finally {
            warn.restore();
        }
    });

    await test("a live fetch that lands after the budget writes the cache", async () => {
        const late = snapshot("late");
        const warn = captureWarn();
        try {
            const value = await loadHomeData(
                async () => {
                    await sleep(150);
                    return late;
                },
                { budgetMs: 50 },
            );
            assert.deepEqual(value, buildShowcaseData());
        } finally {
            warn.restore();
        }
        await sleep(200);
        assert.equal(await cachePeek<HomePageData>("home:data"), late);
    });

    await test("a failing upstream with a cold cache returns the showcase", async () => {
        const value = await loadHomeData(
            async () => {
                throw new Error("TzKT 503");
            },
            { budgetMs: 200 },
        );
        assert.deepEqual(value, buildShowcaseData());
    });

    if (failures > 0) {
        console.log(`\n${failures} failed\n`);
        process.exit(1);
    }
    console.log("\nAll passed\n");
}

main();
