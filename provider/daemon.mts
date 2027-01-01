/**
 * The render provider, as a process that stays up.
 *
 *   npm run provider:daemon
 *
 * It watches the chain for pieces holding their generator's pending document
 * and renders them.
 *
 * Polling, because the queue rule is a comparison against chain state and not
 * an event, so it keeps no cursor and finds new mints, pieces missed while this
 * was down, and pieces inherited from a provider an artist switched away from.
 * The push endpoint below only shortens the wait.
 */
import dotenv from "dotenv";
import { createServer } from "node:http";
import type { CardMinter } from "./claims.mts";
dotenv.config();

const {
    BATCH,
    contractActivities,
    generatorsServed,
    factoriesIgnored,
    nodeNetwork,
    pendingIn,
    prepare,
    commit,
    TzktRateLimitError,
    UnrenderableCodeError,
} = await import("./provider.mts");
const { renderConfigFromEnv } = await import("./render.mts");
const { heartbeat } = await import("./heartbeat.ts");
const { agentTurns } = await import("./turns.mts");
const {
    keyFor,
    isStuck,
    recordFailure,
    recordSuccess,
    markPermanent,
    pruneResolved,
    stuckList,
    STUCK_AFTER,
} = await import("./stuck.mts");

/** How often to look when there is nothing to do. */
const IDLE_MS = Number(process.env.ALEA_POLL_MS || 15_000);
/** Off until asked for, and loopback by default. */
const PUSH_ON = /^(1|on|true|yes)$/i.test(process.env.ALEA_PROVIDER_PUSH || "");
const PUSH_PORT = Number(process.env.ALEA_PROVIDER_PORT || 8787);
const PUSH_BIND = process.env.ALEA_PROVIDER_BIND || "127.0.0.1";
/** How long to wait after a failure, doubling, so a broken dependency is not hammered. */
const BACKOFF_MIN_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60_000;
/** How many pieces may render and pin concurrently while the chain write confirms one at a time. */
const PREPARE_CONCURRENCY = 2;
/** How many generators to query on TzKT at once during a scan pass. */
const SCAN_CONCURRENCY = 2;
/** Re-verify an idle generator after this interval even if its activity level is unchanged. */
const CLEAN_RESCAN_MS = 10 * 60_000;

function log(msg: string) {
    console.log(`${new Date().toISOString()}  ${msg}`);
}

const missing = [
    !process.env.ALEA_PROVIDER_ADDRESS && "ALEA_PROVIDER_ADDRESS",
    !process.env.ALEA_AGENT_SK && "ALEA_AGENT_SK",
    !process.env.PINATA_JWT && "PINATA_JWT",
    !renderConfigFromEnv() && "CF_ACCOUNT_ID / CF_API_TOKEN",
].filter(Boolean);

if (missing.length > 0) {
    console.log(`\nNot configured: ${missing.join(", ")}. See .env.example.\n`);
    process.exit(1);
}

log(`provider ${process.env.ALEA_PROVIDER_ADDRESS}`);

for (const f of await factoriesIgnored()) {
    log(`! ALEA_FACTORIES hides ${f}, which the router lists. Nothing it deploys will render.`);
}

let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
        if (stopping) process.exit(1);
        stopping = true;
        // The piece in flight finishes, so nothing is left half published.
        log(`${sig}, stopping after the current piece`);
        pushServer?.close();
        wake?.();
        cards?.wake();
    });
}

/**
 * The Genuary stamp card minter, on the provider that has the line of claims.
 * Every other one runs without it.
 */
let cards = null as CardMinter | null;
/** What keeps the minter from starting. */
let cardsHeld = null as string | null;

/**
 * Loads the minter on the network the provider's own node is on, whatever the
 * environment calls it. The site's code reads the network as it loads, so the
 * node is asked first. One that has yet to answer holds up the cards and no piece.
 */
async function startCards() {
    while (!stopping) {
        try {
            process.env.NEXT_PUBLIC_TEZOS_NETWORK = await nodeNetwork();
            const { startCardMinter } = await import("./claims.mts");
            cards = startCardMinter(log, () => stopping);
            cardsHeld = null;
            return;
        } catch (e) {
            cardsHeld = e instanceof Error ? e.message : String(e);
            log(`cards: ${cardsHeld}, looking again in ${IDLE_MS / 1000}s`);
            await new Promise((r) => setTimeout(r, IDLE_MS));
        }
    }
}
if (process.env.UPSTASH_REDIS_REST_URL) void startCards();

/**
 * The wait between passes, woken early by a signal or a push. Most of this
 * process's life is spent in here, so a stop checked only at the top of the
 * loop would sit until the interval was up.
 */
let wake: (() => void) | null = null;
const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(finish, ms);
        function finish() {
            clearTimeout(timer);
            wake = null;
            resolve();
        }
        wake = finish;
    });

/**
 * The push endpoint this provider advertises (ALEATORY-001 §5).
 *
 * It carries no authentication and cannot: any UI is entitled to call any
 * provider, and the caller holds none of this provider's secrets, so a
 * credential would mean the endpoint worked only for whoever we shared one
 * with.
 *
 * A tap therefore does one thing, which is shorten the wait before the next
 * read of the chain. Nothing a caller sends is read, kept or believed, and the
 * chain decides the work, so a tap can be ignored at any time with no loss.
 */
let pushServer: ReturnType<typeof createServer> | null = null;

/**
 * The soonest a tap may bring the next scan forward, and so the ceiling on what
 * flooding achieves. Below this a tap is answered and forgotten.
 */
const PUSH_FLOOR_MS = 5_000;
let lastTapAt = 0;

function listen(bind: string, port: number) {
    pushServer = createServer((req, res) => {
        if (req.method !== "POST") {
            req.socket.destroy();
            return;
        }

        // Answered either way. A caller has done nothing wrong by tapping twice.
        const now = Date.now();
        if (now - lastTapAt < PUSH_FLOOR_MS) {
            res.writeHead(202).end();
            return;
        }
        lastTapAt = now;
        res.writeHead(202).end();

        // A tap does not clear the generator-list interval below, which would
        // let a stranger pick how often this runs its heaviest query.
        log("tapped, looking early");
        wake?.();
        cards?.wake();
    });

    // Slow-loris and header-flood limits. Node's defaults are sized for a
    // public web server, not a one-verb endpoint.
    pushServer.maxHeadersCount = 20;
    pushServer.headersTimeout = 3_000;
    pushServer.requestTimeout = 5_000;
    pushServer.keepAliveTimeout = 1_000;
    pushServer.maxRequestsPerSocket = 4;
    pushServer.on("clientError", (_e, socket) => socket.destroy());

    pushServer.listen(port, bind, () => {
        log(`push endpoint on ${bind}:${port}, unauthenticated by design`);
        if (bind !== "127.0.0.1" && bind !== "localhost") {
            log("  bound to a public interface, in plain HTTP.");
            log("  Put a reverse proxy in front for TLS and connection limits.");
            log("  See docs/provider.md, 'The push endpoint'.");
        }
    });
}

let backoff = BACKOFF_MIN_MS;
let served: string[] = [];
let servedAt = 0;
const cleanAtActivity = new Map<string, { level: number; at: number }>();

/**
 * Beaten on every piece of progress rather than once per pass.
 *
 * A pass is unbounded: it walks every pending piece across every generator it
 * serves, and one piece allows a twenty second capture, a gateway warm and a
 * publish that waits for a block. A drop of thirty mints is one pass that runs
 * for minutes and is perfectly healthy, so a beat only at the end would go
 * quiet exactly when the daemon is working hardest.
 */
const beat = heartbeat(process.env.ALEA_HEARTBEAT_URL);

if (PUSH_ON) listen(PUSH_BIND, PUSH_PORT);
else log(`polling every ${IDLE_MS / 1000}s, no push endpoint`);

while (!stopping) {
    try {
        // Rescanning this every tick is most of the work here.
        if (Date.now() - servedAt > 60_000) {
            served = await generatorsServed();
            servedAt = Date.now();
        }

        const startedAt = Date.now();
        const activities =
            served.length > 0
                ? await contractActivities(served).catch(() => new Map<string, number>())
                : new Map<string, number>();

        let published = 0;
        let failed = 0;
        let scanned = 0;
        let unchanged = 0;
        let scanFailed = 0;
        let stuck = 0;
        for (let c = 0; c < served.length && !stopping; c += SCAN_CONCURRENCY) {
            const chunk = served.slice(c, c + SCAN_CONCURRENCY);
            const active: { generator: string; scanKey: string; level?: number }[] = [];
            for (const generator of chunk) {
                // Scan failures aren't per-piece, so track them under a "scan" pseudo-id.
                const scanKey = keyFor(generator, "scan");
                if (isStuck(scanKey)) {
                    stuck++;
                    continue;
                }
                const level = activities.get(generator);
                const clean = cleanAtActivity.get(generator);
                if (
                    level !== undefined &&
                    clean &&
                    clean.level === level &&
                    Date.now() - clean.at < CLEAN_RESCAN_MS
                ) {
                    unchanged++;
                    continue;
                }
                active.push({ generator, scanKey, level });
            }

            if (active.length === 0) continue;
            scanned += active.length;
            const results = await Promise.allSettled(
                active.map(({ generator }) => pendingIn(generator)),
            );

            for (let g = 0; g < active.length && !stopping; g++) {
                const { generator, scanKey, level } = active[g];
                const settled = results[g];
                if (settled.status === "rejected") {
                    scanFailed++;
                    cleanAtActivity.delete(generator);
                    const e: unknown = settled.reason;
                    const message = e instanceof Error ? e.message : String(e);
                    if (e instanceof UnrenderableCodeError) {
                        // Immutable storage: retrying reads the same bytes and fails the
                        // same way forever. Say so once and stop, rather than the
                        // hourly-forever churn a transient failure gets.
                        markPermanent(scanKey, message);
                        log(`scan ${generator}: unrenderable, will not retry: ${message}`);
                    } else if (e instanceof TzktRateLimitError) {
                        // A rate limit belongs to the indexer, so keep the generator out of
                        // the one-hour stuck hold and let the next pass retry it.
                        log(`scan ${generator}: ${message} (rate limited, retrying next pass)`);
                    } else {
                        const { attempts, justStuck } = recordFailure(scanKey, message);
                        log(`scan ${generator}: ${message} (${attempts}/${STUCK_AFTER})`);
                        if (justStuck) {
                            log(
                                `  ${generator} has failed to scan ${STUCK_AFTER} times in a row. ` +
                                    "Skipping for an hour; provider:retry fixes it sooner.",
                            );
                        }
                    }
                    continue;
                }

                const waiting = settled.value;
                recordSuccess(scanKey);
                if (waiting.length === 0 && level !== undefined) {
                    cleanAtActivity.set(generator, { level, at: Date.now() });
                } else {
                    cleanAtActivity.delete(generator);
                }
                pruneResolved(
                    generator,
                    waiting.map((p) => p.tokenId),
                    { partial: waiting.length >= BATCH },
                );

                const queue = waiting.filter((piece) => {
                    const key = keyFor(piece.generator, piece.tokenId);
                    if (isStuck(key)) {
                        // Already failed STUCK_AFTER times. Retrying it every pass
                        // forever was the bug; skip it for an hour, or until
                        // provider:retry runs by hand and clears the mark sooner.
                        stuck++;
                        return false;
                    }
                    return true;
                });

                // Stamp cards wait until these are published.
                const release = agentTurns.hold();
                try {
                    // Prepare up to PREPARE_CONCURRENCY pieces ahead while the previous
                    // one waits on its block confirmation. Publishing stays one at a
                    // time on the agent's single counter.
                    const inFlight = new Map<
                        number,
                        Promise<Awaited<ReturnType<typeof prepare>>>
                    >();
                    let nextToPrepare = 0;

                    function fillPipeline() {
                        while (
                            !stopping &&
                            inFlight.size < PREPARE_CONCURRENCY &&
                            nextToPrepare < queue.length
                        ) {
                            const idx = nextToPrepare++;
                            const piece = queue[idx];
                            log(`rendering ${piece.generator} #${piece.tokenId}`);
                            // Before the work, not only after it: a capture that takes
                            // twenty seconds is progress and should sound like it.
                            beat({ status: "up", msg: `rendering #${piece.tokenId}` });
                            const p = prepare(piece);
                            // Suppress unhandledRejection while waiting for the commit
                            // loop to reach this index; the await below handles it.
                            p.catch(() => {});
                            inFlight.set(idx, p);
                        }
                    }

                    fillPipeline();
                    for (let i = 0; i < queue.length; i++) {
                        const task = inFlight.get(i);
                        if (!task) break;
                        inFlight.delete(i);
                        const piece = queue[i];
                        const key = keyFor(piece.generator, piece.tokenId);
                        try {
                            const prepared = await task;
                            fillPipeline();
                            const hash = await commit(piece, prepared);
                            published++;
                            recordSuccess(key);
                            log(`  published ${hash}`);
                            beat({ status: "up", msg: `published #${piece.tokenId}` });
                        } catch (e) {
                            fillPipeline();
                            // One bad piece must not stop the queue. It stays pending
                            // and the next pass tries again, up to the cap.
                            failed++;
                            const message = e instanceof Error ? e.message : String(e);
                            const { attempts, justStuck } = recordFailure(key, message);
                            log(`  FAILED (${attempts}/${STUCK_AFTER}): ${message}`);
                            if (justStuck) {
                                log(
                                    `  ${piece.generator} #${piece.tokenId} has failed ${STUCK_AFTER} times ` +
                                        "in a row. Skipping for an hour; provider:retry fixes it sooner.",
                                );
                            }
                        }
                    }
                } finally {
                    release();
                }
            }
        }

        // served.length, not scanned: an all-stuck pass leaves scanned at 0 too,
        // while an all-idle pass skipped unchanged generators cleanly.
        const blind = served.length > 0 && unchanged === 0 && scanFailed === scanned;
        // Said and not down: pieces are rendering, which is what the monitor watches.
        const cardProblem = cardsHeld ?? cards?.problem();
        beat({
            status: blind ? "down" : "up",
            msg: blind
                ? `every scan failed (${scanned} generators)`
                : (cardProblem ? `stamp cards: ${cardProblem}; ` : "") +
                  `${scanned} scanned, ${unchanged} idle, ${scanFailed} scan failed, ` +
                  `${published} published, ${failed} failed, ${stuck} stuck (skipped)`,
            ping: Date.now() - startedAt,
        });
        if (stuck > 0) {
            // A permanent mark was already announced once, when it was made.
            // Repeating it every pass forever is the noise this is avoiding.
            for (const { key, entry } of stuckList().filter(({ entry }) => !entry.permanent)) {
                log(`  stuck: ${key}  ${entry.attempts} attempts  last: ${entry.lastError}`);
            }
        }

        backoff = BACKOFF_MIN_MS;
        // Straight back round when there was work, so a busy generator does
        // not wait a full interval between pieces.
        await sleep(published > 0 ? 1_000 : IDLE_MS);
    } catch (e) {
        // Not one piece, so back off rather than spin.
        log(`cycle failed: ${e instanceof Error ? e.message : e}`);
        log(`  retrying in ${backoff / 1000}s`);
        beat({ status: "down", msg: `cycle failed: ${e instanceof Error ? e.message : e}` });
        await sleep(backoff);
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
    }
}

await cards?.stopped;
log("stopped");
process.exit(0);
