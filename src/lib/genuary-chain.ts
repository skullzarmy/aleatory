/**
 * Server-side TzKT chain reader for Genuary 2027 entries, seal times,
 * cutoff-block historical metadata/collaborators, and cutoff blocks.
 * Wrapped in `cacheWrap` so public pages stay fast and resilient. What a day's
 * entries were at its cutoff is kept in the event store once the day has settled.
 */
import { finishAfterResponse } from "./after-response";
import { BLOCKED_GENERATORS } from "./blocklist";
import { cacheWrap, peekCache } from "./cache";
import { fetchAllGenerators, type GeneratorSummary } from "./generator";
import { dayCutoffIso, evaluateGenuaryEntry } from "./genuary";
import {
    eventWindowEndIso,
    genuaryEntryDayCore,
    stateLevelForCutoff,
    type DrawSeedBlock,
} from "./genuary-draw-core.mjs";
import {
    creatorsOf,
    inWindow,
    listGenerators,
    readDocument,
    readSealTimes,
    readStates,
    whole,
    type GeneratorState,
    type ListedGenerator,
    type TzktGet,
} from "./genuary-entry-read.mjs";
import {
    getEffectiveBlocklist,
    getGenuaryNow,
    getGenuaryStorePrefix,
    getGenuaryWindowStartIso,
    hdelField,
    hgetAll,
    hsetFields,
    hsetMissing,
    revealedThroughDay,
    safePublicRead,
    StoreUnavailableError,
} from "./genuary-store";
import { allFactories, readAddresses } from "./router";
import { fetchPausedStates, indexerJson, type TzktContract } from "./tzkt";
import { ipfsImageUrl } from "@/utils/ipfs";

export interface GenuaryChainEntry {
    readonly address: string;
    readonly name: string;
    readonly sealedAt: string;
    readonly day: number;
    readonly browseDay: number | null;
    readonly tags: string[];
    readonly creators: string[];
    readonly coverUrl?: string;
    /** The piece's card: the catalog's, or what the scan knows when it has none. */
    readonly generatorSummary: GeneratorSummary;
}

export interface GenuaryExcludedEntry {
    readonly address: string;
    readonly day: number;
    readonly reason: "Blocklisted";
}

export interface GenuaryCatalogSnapshot {
    readonly factories: string[];
    readonly entries: GenuaryChainEntry[];
    readonly excluded: GenuaryExcludedEntry[];
    /** True when the scan could not finish, so entries may be missing. */
    readonly partial?: boolean;
    /** The chain's head when the scan began: everything up to it is in here. */
    readonly headLevel?: number;
    /** True when any read of the scan went unanswered, so one entry may be missing or misread. */
    readonly unsure?: boolean;
}

/** Addresses named in one TzKT query. */
export const CHUNK_SIZE = 40;

export class OutOfTime extends Error {}

/** `work`, or `OutOfTime` once `deadline` has passed. */
export async function within<T>(deadline: number, work: () => Promise<T>): Promise<T> {
    const left = deadline - Date.now();
    if (left <= 0) throw new OutOfTime();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            work(),
            new Promise<never>((_, reject) => {
                timer = setTimeout(() => reject(new OutOfTime()), left);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Fetches the first Tezos block at or after day N's UTC cutoff (Jan N+1 00:00 UTC).
 * Returns null when the cutoff block does not exist on chain yet.
 */
export async function fetchCutoffBlock(day: number): Promise<DrawSeedBlock | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const cutoff = dayCutoffIso(day, windowStartIso);
    return cacheWrap<DrawSeedBlock | null>(
        `genuary:cutoff:${windowStartIso}:${day}`,
        async () => {
            const qs = new URLSearchParams({
                "timestamp.ge": cutoff,
                "sort.asc": "level",
                limit: "1",
                select: "level,hash,timestamp",
            });
            const rows = await indexerJson<DrawSeedBlock[]>(`/v1/blocks?${qs}`).catch(() => null);
            const block = rows?.[0];
            if (!block || typeof block.hash !== "string" || typeof block.level !== "number") {
                return null;
            }
            return { level: block.level, hash: block.hash, timestamp: block.timestamp };
        },
        {
            freshMs: 300_000,
            l1Ms: 60_000,
            redisTtlSec: 86_400,
            staleOk: (b) => b !== null,
        },
    );
}

/** A generator sealed in the window, as its day's cutoff found it. */
interface GenuaryCandidate {
    address: string;
    name: string;
    sealedAt: string;
    day: number;
    tagsAtCutoff: unknown;
    creators: string[];
    coverUrl?: string;
}

interface RawGenuaryCandidates {
    factories: string[];
    /** True when the scan could not finish; never cached. */
    partial?: boolean;
    headLevel?: number;
    unsure?: boolean;
    candidates: GenuaryCandidate[];
}

/** A generator sealed in the window, before what it held at its day's cutoff is read. */
interface SealedInWindow {
    readonly generator: ListedGenerator;
    readonly sealedAt: string;
    readonly day: number;
}

function toCandidate(
    { generator, sealedAt, day }: SealedInWindow,
    state: GeneratorState,
): GenuaryCandidate {
    const { name, tags, cover } = readDocument(state.content);
    return {
        address: generator.address,
        name: name || generator.alias || generator.address,
        sealedAt,
        day,
        tagsAtCutoff: tags,
        creators: creatorsOf(state),
        coverUrl: cover ? ipfsImageUrl(cover) : undefined,
    };
}

/** The last block before `day`'s cutoff, or null while the day has yet to close. */
async function fetchStateLevel(day: number): Promise<number | null> {
    const cutoff = await fetchCutoffBlock(day);
    return cutoff === null ? null : stateLevelForCutoff(cutoff.level);
}

function entriesCacheKey(windowStartIso: string): string {
    return `genuary:entries:v3:${windowStartIso}`;
}

function buildSnapshotFromCandidates(
    raw: RawGenuaryCandidates,
    blocked: ReadonlySet<string>,
    summaryByAddr: ReadonlyMap<string, GeneratorSummary>,
    windowStartIso: string,
    pauses: ReadonlyMap<string, boolean> = new Map(),
): GenuaryCatalogSnapshot {
    const entries: GenuaryChainEntry[] = [];
    const excluded: GenuaryExcludedEntry[] = [];

    for (const c of raw.candidates) {
        const res = evaluateGenuaryEntry({
            address: c.address,
            sealedAtIso: c.sealedAt,
            tagsAtCutoff: c.tagsAtCutoff,
            blocked,
            windowStartIso,
        });
        if (!res.eligible) {
            if (res.reason === "Blocklisted" && res.day !== null) {
                excluded.push({ address: c.address, day: res.day, reason: "Blocklisted" });
            }
            continue;
        }
        const summary = summaryByAddr.get(c.address);
        const creators = c.creators.length > 0 ? c.creators : (summary?.artists ?? []);
        const coverUrl = summary?.coverUrl || c.coverUrl;
        entries.push({
            address: c.address,
            name: summary?.name || c.name,
            sealedAt: c.sealedAt,
            day: res.day,
            browseDay: res.browseDay,
            tags: Array.isArray(c.tagsAtCutoff)
                ? c.tagsAtCutoff.filter((t): t is string => typeof t === "string")
                : [],
            creators,
            coverUrl,
            generatorSummary: summary
                ? { ...summary, coverUrl }
                : {
                      address: c.address,
                      name: c.name,
                      artists: creators,
                      coverUrl,
                      coverOk: Boolean(coverUrl),
                      minted: 0,
                      editionSize: 0,
                      firstActivity: c.sealedAt,
                      paused: pauses.get(c.address) ?? false,
                      sealed: true,
                  },
        });
    }

    entries.sort((a, b) => b.sealedAt.localeCompare(a.sealedAt));
    return {
        factories: raw.factories,
        entries,
        excluded,
        partial: raw.partial,
        headLevel: raw.headLevel,
        unsure: raw.unsure,
    };
}

/**
 * Non-blocking cache lookup for generator pages. Returns the cached Genuary
 * entry snapshot when warm, or null on a cold cache while refreshing in the
 * background so generator pages never block on a chain scan.
 */
export async function getCachedGenuaryEntriesNonBlocking(): Promise<GenuaryCatalogSnapshot | null> {
    const windowStartIso = getGenuaryWindowStartIso();
    const hit = await peekCache<RawGenuaryCandidates>(entriesCacheKey(windowStartIso), {
        freshMs: 60_000,
        l1Ms: 30_000,
    });
    if (!hit) {
        void fetchGenuaryEntries().catch(() => {});
        return null;
    }
    if (hit.stale) {
        void fetchGenuaryEntries().catch(() => {});
    }
    const { data: blocked } = await safePublicRead(
        "chain:blocklist",
        () => getEffectiveBlocklist(),
        BLOCKED_GENERATORS,
    );
    return buildSnapshotFromCandidates(hit.data, blocked, new Map(), windowStartIso);
}

/**
 * Generator address to Genuary day, for the entry badge on every surface a
 * generator or piece shows. Reads the same non-blocking snapshot as generator
 * pages, so a cold cache returns an empty map while the scan warms.
 */
export async function getGenuaryEntryDays(): Promise<ReadonlyMap<string, number>> {
    const snap = await getCachedGenuaryEntriesNonBlocking().catch(() => null);
    const days = new Map<string, number>();
    if (!snap) return days;
    const maxRevealed = revealedThroughDay(getGenuaryNow());
    for (const entry of snap.entries) {
        if (entry.day <= maxRevealed) days.set(entry.address, entry.day);
    }
    return days;
}

/** How long one scan may read for. A page waits on it when nothing is cached. */
const SCAN_MS = 30_000;
/** How long a finished scan waits for the catalog, which only dresses its entries. */
const CATALOG_MS = 10_000;
/** How long it then waits for the pauses of entries the catalog did not answer for. */
const PAUSES_MS = 5_000;
/** Blocks past a day's cutoff, and past a generator's last call, before what was read is kept. */
const SETTLED_AFTER = 150;
/** Generators a scan may leave for its next run and still stand for the event. */
const STRAGGLERS = 2;

/** Bump when what a candidate holds, or how it is read, changes. */
const LEDGER_VERSION = 1;

/** The entries of days that have closed, by generator, as their cutoffs found them. */
function ledgerKey(windowStartIso: string): string {
    return `${getGenuaryStorePrefix()}entries-ledger:v${LEDGER_VERSION}:${windowStartIso.slice(0, 10)}`;
}

/**
 * Every generator sealed in the window, as its day's cutoff found it. Days that
 * have settled come from the ledger, so a scan reads the factories' lists and
 * whatever is still open. One that runs out of time keeps the days it finished.
 */
async function scanEntries(windowStartIso: string): Promise<RawGenuaryCandidates> {
    const deadline = Date.now() + SCAN_MS;
    const get: TzktGet = (path) => within(deadline, () => indexerJson(path));
    let unsure = false;
    let partial = false;
    const missed = () => {
        unsure = true;
        return null;
    };

    const [head, kept] = await Promise.all([
        get<{ level?: number }>("/v1/head").catch(missed),
        hgetAll(ledgerKey(windowStartIso)).catch(() => null),
        // `allFactories` names what it can of an unreadable router, which is not all of it.
        within(deadline, () => readAddresses()).catch(() => {
            partial = true;
            missed();
        }),
    ]);
    const headLevel = head?.level;
    const factories = [...new Set(await allFactories())];
    if (factories.length === 0) return { factories: [], candidates: [], partial, unsure: true };

    const lists = await Promise.all(
        factories.map((f) =>
            listGenerators(get, f).catch(() => {
                partial = true;
                return [];
            }),
        ),
    );
    const generators = inWindow(lists, windowStartIso, eventWindowEndIso(windowStartIso));
    const found = new Map<string, GenuaryCandidate>();
    for (const { address } of generators) {
        const settled = kept?.[address] as GenuaryCandidate | undefined;
        if (settled) found.set(address, settled);
    }

    const toRead = generators.filter((g) => !found.has(g.address));
    const sealTimes = await readSealTimes(get, toRead);
    const lost = toRead.map((g) => g.address).filter((a) => !sealTimes.has(a));
    const sealed = toRead
        .flatMap((generator): SealedInWindow[] => {
            const sealedAt = sealTimes.get(generator.address) ?? null;
            const day = genuaryEntryDayCore(sealedAt, windowStartIso);
            return sealedAt !== null && day !== null ? [{ generator, sealedAt, day }] : [];
        })
        // Closed days first: what is read of them is kept, whatever becomes of the rest.
        .sort((a, b) => a.day - b.day);

    // Resolve cutoff blocks once per distinct day present.
    const levelOf = new Map<number, number | null>();
    await Promise.all(
        [...new Set(sealed.map((s) => s.day))].map(async (d) => {
            const level = await within(deadline, () => fetchStateLevel(d)).catch(() => null);
            levelOf.set(d, level);
            const closed = Date.parse(dayCutoffIso(d, windowStartIso)) <= Date.now();
            if (level === null && closed) unsure = true;
        }),
    );

    const byAddress = new Map(sealed.map((s) => [s.generator.address, s]));
    const settledBy = (headLevel ?? 0) - SETTLED_AFTER;
    const read = await readStates(
        get,
        sealed.map(({ generator, day }) => ({ generator, level: levelOf.get(day) ?? null })),
        headLevel ?? 0,
        async (states) => {
            const settled: Record<string, GenuaryCandidate> = {};
            for (const [address, state] of states) {
                const of = byAddress.get(address);
                if (!of) continue;
                const candidate = toCandidate(of, state);
                found.set(address, candidate);
                const quietSince = Math.max(
                    levelOf.get(of.day) ?? Infinity,
                    of.generator.lastActivity ?? Infinity,
                );
                if (quietSince <= settledBy) settled[address] = candidate;
            }
            if (kept) await hsetFields(ledgerKey(windowStartIso), settled).catch(() => {});
        },
    );
    lost.push(...[...byAddress.keys()].filter((a) => !read.has(a)));

    if (lost.length > 0) {
        unsure = true;
        const last = await peekCache<RawGenuaryCandidates>(entriesCacheKey(windowStartIso));
        const before = new Map(last?.data.candidates.map((c) => [c.address, c]));
        let unread = 0;
        for (const address of lost) {
            const candidate = before.get(address);
            if (candidate) found.set(address, candidate);
            else unread++;
        }
        if (unread > STRAGGLERS || Date.now() >= deadline) partial = true;
    }

    const candidates = generators.flatMap((g) => found.get(g.address) ?? []);
    return { factories, candidates, partial, headLevel, unsure };
}

/**
 * Evaluates every generator the scan found sealed during the 31-day event window
 * against the effective blocklist, which is read each time.
 *
 * `noted` adds the entries `noteEntry` read ahead of the scan, for a page whose
 * artist has just published. Draws, counts and claims go by the scan alone.
 */
export async function fetchGenuaryEntries({
    noted = false,
}: {
    readonly noted?: boolean;
} = {}): Promise<GenuaryCatalogSnapshot> {
    const windowStartIso = getGenuaryWindowStartIso();

    const [{ data: blocked }, notes, raw] = await Promise.all([
        safePublicRead("chain:blocklist", () => getEffectiveBlocklist(), BLOCKED_GENERATORS),
        noted ? notedEntries(windowStartIso).catch(() => []) : [],
        cacheWrap<RawGenuaryCandidates>(
            entriesCacheKey(windowStartIso),
            () => scanEntries(windowStartIso),
            {
                freshMs: 60_000,
                l1Ms: 30_000,
                redisTtlSec: 86_400,
                // A scan that did not finish must not be served as the event's entries.
                staleOk: (data) => !data.partial,
                keepAlive: finishAfterResponse,
            },
        ),
    ]);

    // Paused pieces too: each is still an entry, and `onShow` is what hides it.
    const catalog = await within(Date.now() + CATALOG_MS, () =>
        fetchAllGenerators({ paused: true, sealed: true }),
    ).catch((): GeneratorSummary[] => []);
    const summaryByAddr = new Map(catalog.map((g) => [g.address, g]));
    const candidates = [...raw.candidates, ...notes.filter((n) => isAhead(n, raw))];
    const unlisted = candidates.map((c) => c.address).filter((a) => !summaryByAddr.has(a));
    const pauses = await within(Date.now() + PAUSES_MS, () => fetchPausedStates(unlisted)).catch(
        () => new Map<string, boolean>(),
    );

    return buildSnapshotFromCandidates(
        { ...raw, candidates },
        blocked,
        summaryByAddr,
        windowStartIso,
        pauses,
    );
}

/**
 * The entries the public showing has. Pausing its sale is how an artist hides a
 * piece, here as in the catalog, and it is still an entry for everything that
 * counts one. A pause that could not be read shows the piece.
 */
export function onShow(entries: readonly GenuaryChainEntry[]): GenuaryChainEntry[] {
    return entries.filter((e) => !e.generatorSummary.paused);
}

/** An entry read on its own, moments after it was published, and the head it was read at. */
interface NotedEntry extends GenuaryCandidate {
    level: number;
}

/** How long an entry noted ahead of the scan is kept, which is long past the scan finding it. */
const NOTED_SECONDS = 3_600;

function notedKey(windowStartIso: string): string {
    return `${getGenuaryStorePrefix()}entries:noted:${windowStartIso.slice(0, 10)}`;
}

async function notedEntries(windowStartIso: string): Promise<NotedEntry[]> {
    return Object.values(await hgetAll(notedKey(windowStartIso))) as NotedEntry[];
}

/** A whole scan that has read a note's block has the last word on it. */
function isAhead(
    note: NotedEntry,
    scan: Pick<RawGenuaryCandidates, "headLevel" | "partial" | "unsure"> & {
        readonly candidates: readonly { readonly address: string }[];
    },
): boolean {
    if (scan.candidates.some((c) => c.address === note.address)) return false;
    return Boolean(scan.partial || scan.unsure) || (scan.headLevel ?? 0) < note.level;
}

/** A generator somebody published, and the operation that made it when that is what sealed it. */
export interface Published {
    readonly generator: string;
    readonly operation: string | null;
}

/** What `wallet` deployed or sealed since `sinceIso`, whatever made the contract, newest first. */
export async function fetchPublished(wallet: string, sinceIso: string): Promise<Published[]> {
    const range = `status=applied&timestamp.ge=${encodeURIComponent(sinceIso)}&sort.desc=id&limit=10`;
    const [deployed, sealed] = await Promise.all([
        indexerJson<Array<{ hash: string; originatedContract?: { address?: string } }>>(
            `/v1/operations/originations?initiator=${wallet}&${range}&select=hash,originatedContract`,
        ),
        indexerJson<Array<{ target?: { address?: string } }>>(
            `/v1/operations/transactions?sender=${wallet}&entrypoint=seal_code&${range}&select=hash,target`,
        ),
    ]).catch(() => {
        throw new StoreUnavailableError("TzKT did not say what was published");
    });
    const found = new Map<string, Published>();
    for (const row of deployed ?? []) {
        const generator = row.originatedContract?.address;
        if (generator) found.set(generator, { generator, operation: row.hash });
    }
    for (const row of sealed ?? []) {
        const generator = row.target?.address;
        if (generator && !found.has(generator))
            found.set(generator, { generator, operation: null });
    }
    return [...found.values()];
}

/** `generator` as an entry, or null when it cannot be one. Throws until TzKT has it whole. */
async function readNote(generator: string, windowStartIso: string): Promise<NotedEntry | null> {
    const [head, contract, { factories }] = await Promise.all([
        indexerJson<{ level?: number }>("/v1/head"),
        indexerJson<TzktContract & ListedGenerator>(`/v1/contracts/${generator}`),
        readAddresses(),
    ]);
    if (!head?.level || !contract?.creator) throw new Error(`TzKT has yet to show ${generator}`);
    if (!factories.includes(contract.creator.address)) return null;

    const seals = whole(await readSealTimes(indexerJson, [contract]), [generator]);
    const sealedAt = seals.get(generator) ?? null;
    if (sealedAt === null) throw new Error(`${generator} is unsealed`);
    const day = genuaryEntryDayCore(sealedAt, windowStartIso);
    if (day === null) return null;
    const wanted = [{ generator: contract, level: await fetchStateLevel(day) }];
    const states = whole(await readStates(indexerJson, wanted, head.level), [generator]);
    const [state] = states.values();
    const entry = toCandidate({ generator: contract, sealedAt, day }, state);
    return { ...entry, level: head.level };
}

/**
 * Reads one generator from the chain the way the scan does and, if it is an
 * entry the scan has yet to see, notes it for `fetchGenuaryEntries({ noted })`.
 * Everything in the note comes from the chain, so all a caller can do is ask
 * for what is true. False until the indexer has the sealed generator whole.
 */
export async function noteEntry(generator: string): Promise<boolean> {
    const windowStartIso = getGenuaryWindowStartIso();
    const scan = await fetchGenuaryEntries();
    if ([...scan.entries, ...scan.excluded].some((e) => e.address === generator)) return true;

    const note = await readNote(generator, windowStartIso).catch(() => undefined);
    if (note === undefined) return false;
    if (note === null) return true;
    const { eligible } = evaluateGenuaryEntry({
        address: generator,
        sealedAtIso: note.sealedAt,
        tagsAtCutoff: note.tagsAtCutoff,
        blocked: BLOCKED_GENERATORS,
        windowStartIso,
    });
    if (!eligible) return true;

    const key = notedKey(windowStartIso);
    const passed = (await notedEntries(windowStartIso)).filter(
        (n) => !isAhead(n, { ...scan, candidates: scan.entries }),
    );
    await Promise.all(passed.map((n) => hdelField(key, n.address)));
    await hsetMissing([{ key, field: generator, value: note }], NOTED_SECONDS);
    return true;
}
