/**
 * Reads what the Genuary draw, Cup, ballot and stamps go by from TzKT: when each
 * generator's code was sealed, the metadata and creators it had at its day's
 * cutoff, and who has administered it. Many generators to a request, then one at
 * a time for any a request did not settle.
 *
 * Shared by the site, `scripts/genuary-draw.mjs`, `scripts/genuary-cup.mjs` and
 * the admin console, which keeps an identical copy. No dependencies.
 *
 * `get` answers a TzKT path with its JSON, or null when TzKT says there is
 * nothing there, and throws when TzKT does not answer. TzKT ignores a parameter
 * an endpoint does not have, so rows are matched here to what was asked, and
 * `src/lib/indexer.test.ts` sends these requests to the real one.
 */

/** Addresses named in one request. A request line has room for about two hundred. */
export const GENERATORS_AT_ONCE = 100;
/** Generators in one request for metadata, whose every row carries a document. */
export const DOCUMENTS_AT_ONCE = 40;
const GENERATORS_PAGE = 200;
const ROWS_PAGE = 1000;
/** Requests that wait on each other at once. `get` sets the pace. */
const ABREAST = 6;
/** Blocks one TzKT server may be behind another: about a minute. */
const SERVER_LAG = 10;

const LISTED = [
    "address,alias,firstActivityTime,lastActivityTime,lastActivity",
    "storage.art.code_sealed as sealed",
    "storage.collab.confirmed as confirmed",
    "storage.administrator as administrator",
].join(",");

/** Calls that leave a generator's administrator and its confirmed creators as they are. */
const LEAVE_CREATORS = [
    "mint",
    "transfer",
    "update_operators",
    "balance_of",
    "set_token_metadata",
    "set_metadata",
    "set_price",
    "set_paused",
    "set_edition_size",
    "set_provider",
    "append_code",
    "seal_code",
    "propose_admin",
].join(",");

/** `items`, no more than `size` at a time. */
export function chunks(items, size) {
    const out = [];
    for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
    return out;
}

/** `work` on every item, a few of them at once. Its answers keep the order of the items. */
export async function pool(items, work) {
    const out = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await work(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(ABREAST, items.length) }, worker));
    return out;
}

/** Every row `path` has, a page at a time. */
export async function pages(get, path, size = ROWS_PAGE) {
    const out = [];
    for (;;) {
        const page = await get(`${path}&limit=${size}&offset=${out.length}`);
        if (!Array.isArray(page)) throw new Error(`TzKT sent no rows for ${path.split("?")[0]}`);
        out.push(...page);
        if (page.length < size) return out;
    }
}

/**
 * `batch` over `items`, then `alone` for each one it left out. An item neither
 * could read is missing from the answer. `done` hears each batch as it lands.
 */
async function readAll(items, size, addressOf, { batch, alone, done }) {
    const all = new Map();
    await pool(chunks(items, size), async (part) => {
        const found = part.length > 1 ? await batch(part).catch(() => new Map()) : new Map();
        const left = part.filter((item) => !found.has(addressOf(item)));
        await pool(left, async (item) => {
            try {
                found.set(addressOf(item), await alone(item));
            } catch {
                // Missing from the answer, which is how the caller hears of it.
            }
        });
        for (const [address, value] of found) all.set(address, value);
        await done?.(found);
    });
    return all;
}

/**
 * `read` as a `get` that starts one request every `everyMs` and asks again, a
 * little later each time, when one fails.
 */
export function paced(read, everyMs = 100, attempts = 5) {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    let free = 0;
    return async (path) => {
        for (let attempt = 1; ; attempt++) {
            const start = Math.max(Date.now(), free);
            free = start + everyMs;
            await wait(start - Date.now());
            try {
                return await read(path);
            } catch (err) {
                if (attempt === attempts) throw err;
                await wait(200 * 2 ** (attempt - 1) * (1 + Math.random()));
            }
        }
    };
}

/** `found`, or an error when it is missing any of `addresses`. */
export function whole(found, addresses) {
    const lost = addresses.filter((a) => !found.has(a));
    if (lost.length > 0) {
        throw new Error(`TzKT did not answer for ${lost.length} generators, ${lost[0]} first`);
    }
    return found;
}

const addressOf = (generator) => generator.address;
const named = (generators) => generators.map(addressOf).join(",");

/** Every template has an administrator, so without one the storage was not read. */
const hasStorage = (generator) => typeof generator.administrator === "string";

/** Every generator `factory` made, newest first, with the storage the reads below go by. */
export function listGenerators(get, factory) {
    return pages(
        get,
        `/v1/contracts?creator=${factory}&sort.desc=firstActivityTime&includeStorage=true&select=${encodeURIComponent(LISTED)}`,
        GENERATORS_PAGE,
    );
}

/** The generators of several lists that can have been sealed in the window, each once. */
export function inWindow(lists, windowStartIso, windowEndIso) {
    const startMs = Date.parse(windowStartIso);
    const endMs = Date.parse(windowEndIso);
    const out = new Map();
    for (const g of lists.flat()) {
        if (!g?.address || out.has(g.address)) continue;
        const firstMs = g.firstActivityTime ? Date.parse(g.firstActivityTime) : 0;
        const lastMs = g.lastActivityTime ? Date.parse(g.lastActivityTime) : 0;
        if (firstMs >= endMs) continue;
        if (lastMs > 0 && lastMs < startMs) continue;
        out.set(g.address, g);
    }
    return [...out.values()];
}

/**
 * When each generator's code was sealed: at its `seal_code` call, or at its
 * deploy when its code was whole from the start. Null when it is unsealed.
 */
export function readSealTimes(get, generators) {
    return readAll(generators, GENERATORS_AT_ONCE, addressOf, {
        batch: (part) => sealTimes(get, part),
        alone: (generator) => sealTime(get, generator),
    });
}

async function sealTimes(get, generators) {
    // One field alone comes as bare values, so there are always two.
    const [seals, pieces] = await Promise.all(
        ["seal_code", "append_code"].map((entrypoint) =>
            pages(
                get,
                `/v1/operations/transactions?target.in=${named(generators)}&entrypoint=${entrypoint}&status=applied&sort.asc=level&select=target,timestamp`,
            ),
        ),
    );
    const sealedAt = new Map();
    for (const { target, timestamp } of seals) {
        if (timestamp && !sealedAt.has(target?.address)) sealedAt.set(target?.address, timestamp);
    }
    const inPieces = new Set(pieces.map((p) => p.target?.address));
    const out = new Map();
    for (const g of generators) {
        if (sealedAt.has(g.address)) out.set(g.address, sealedAt.get(g.address));
        else if (g.sealed === false) out.set(g.address, null);
        // Code written in pieces ends with a `seal_code` call, so finding the pieces
        // without the call means the call has yet to reach the server that answered.
        else if (hasStorage(g) && !inPieces.has(g.address)) {
            out.set(g.address, g.firstActivityTime ?? null);
        }
    }
    return out;
}

async function sealTime(get, { address, firstActivityTime }) {
    const calls = (entrypoint) =>
        get(
            `/v1/operations/transactions?target=${address}&entrypoint=${entrypoint}&status=applied&sort.asc=level&limit=1&select=level,timestamp`,
        );
    const [seal] = (await calls("seal_code")) ?? [];
    if (seal?.timestamp) return seal.timestamp;
    const sealed = await get(`/v1/contracts/${address}/storage?path=art.code_sealed`);
    if (sealed === false) return null;
    if ((await calls("append_code"))?.length) {
        throw new Error(`TzKT has yet to show the seal of ${address}`);
    }
    return firstActivityTime ?? null;
}

/** Each generator's current metadata document in hex, or the one it had at the level `at` gives. */
export async function readDocuments(get, addresses, at = () => null) {
    const levels = new Map(addresses.map((a) => [a, at(a)]));
    const out = new Map();
    const updates = await pages(
        get,
        `/v1/bigmaps/updates?contract.in=${addresses.join(",")}&path=metadata&sort.asc=id`,
    );
    for (const { contract, path, level, content } of updates) {
        const upTo = levels.get(contract?.address);
        if (upTo === undefined || path !== "metadata" || content?.key !== "content") continue;
        if (typeof level !== "number" || (upTo !== null && level > upTo)) continue;
        if (typeof content.value === "string") out.set(contract.address, content.value);
        else out.delete(contract.address);
    }
    return out;
}

/**
 * Each generator's metadata document and creators at its `level`, or as they
 * stand when that is null. `head` is the chain's head from before the generators
 * were listed.
 */
export function readStates(get, wanted, head, done) {
    const documents = new Map();
    return readAll(wanted, DOCUMENTS_AT_ONCE, (w) => w.generator.address, {
        batch: (part) => states(get, part, head, documents),
        alone: (w) => state(get, w, documents.get(w.generator.address)),
        done,
    });
}

async function states(get, wanted, head, documents) {
    const levels = new Map(wanted.map((w) => [w.generator.address, w.level]));
    // The list holds today's creators. They are the creators at the cutoff unless
    // a call since then could have changed them.
    const touchedBy = (level) => (w) => !((w.generator.lastActivity ?? Infinity) <= level);
    const touched = wanted.filter((w) => w.level !== null && touchedBy(w.level)(w));
    const changed = new Set(
        touched.filter(touchedBy(head - SERVER_LAG)).map((w) => w.generator.address),
    );
    const asked = touched.filter((w) => !changed.has(w.generator.address));
    const [, calls] = await Promise.all([
        readDocuments(get, [...levels.keys()], (a) => levels.get(a)).then((found) => {
            for (const [address, content] of found) documents.set(address, content);
        }),
        asked.length === 0
            ? []
            : pages(
                  get,
                  `/v1/operations/transactions?target.in=${named(asked.map((w) => w.generator))}&entrypoint.ni=${LEAVE_CREATORS}&status=applied&level.gt=${Math.min(...asked.map((w) => w.level))}&select=target,level`,
              ),
    ]);
    for (const { target, level } of calls) {
        const cutoff = levels.get(target?.address);
        if (typeof cutoff === "number" && !(level <= cutoff)) changed.add(target.address);
    }
    const out = new Map();
    for (const { generator } of wanted) {
        const { address, confirmed, administrator } = generator;
        const content = documents.get(address);
        if (content === undefined || changed.has(address) || !hasStorage(generator)) continue;
        out.set(address, { content, confirmed, administrator });
    }
    return out;
}

async function state(get, { generator: { address }, level }, content) {
    const metadata = `/v1/contracts/${address}/bigmaps/metadata`;
    const at = level === null ? "" : `level=${level}&`;
    const document = level === null ? "keys/content" : `historical_keys/${level}/content`;
    const [read, collab, administrator] = await Promise.all([
        content === undefined ? get(`${metadata}/${document}`) : { value: content },
        get(`/v1/contracts/${address}/storage?${at}path=collab`),
        get(`/v1/contracts/${address}/storage?${at}path=administrator`),
    ]);
    return { content: read?.value ?? null, confirmed: collab?.confirmed, administrator };
}

/** The name, tags and cover a metadata document gives. Empty for one that is not a document. */
export function readDocument(hex) {
    if (typeof hex !== "string") return {};
    const pairs = hex.replace(/^0x/, "").match(/../g) ?? [];
    let doc;
    try {
        doc = JSON.parse(new TextDecoder().decode(Uint8Array.from(pairs, (p) => parseInt(p, 16))));
    } catch {
        return {};
    }
    const text = (value) => (typeof value === "string" ? value : undefined);
    return {
        name: text(doc?.name),
        tags: doc?.tags,
        cover: text(doc?.displayUri) ?? text(doc?.thumbnailUri),
    };
}

/**
 * Who a generator credits: whoever holds it first, then everyone else confirmed,
 * alphabetically. The holder alone on a template older than collaborations.
 */
export function creatorsOf({ confirmed, administrator }) {
    const names = Array.isArray(confirmed)
        ? confirmed.filter((a) => typeof a === "string").sort()
        : [];
    if (typeof administrator !== "string") return names;
    if (names.length === 0) return [administrator];
    if (!names.includes(administrator)) return names;
    return [administrator, ...names.filter((a) => a !== administrator)];
}

/**
 * Everything sealed in the window, as its day's cutoff found it, or an error if
 * any of it could not be read. `dayOf` gives a seal time's day, or null outside
 * the window. `stateLevelOf` gives the last block of a day that has closed.
 */
export async function readSealed(
    get,
    factories,
    { windowStartIso, windowEndIso, dayOf, stateLevelOf },
) {
    const head = (await get("/v1/head"))?.level ?? 0;
    const lists = await Promise.all(factories.map((f) => listGenerators(get, f)));
    const generators = inWindow(lists, windowStartIso, windowEndIso);
    const seals = whole(await readSealTimes(get, generators), generators.map(addressOf));
    const sealed = generators.flatMap((generator) => {
        const sealedAt = seals.get(generator.address);
        const day = sealedAt === null ? null : dayOf(sealedAt);
        return day === null ? [] : [{ generator, sealedAt, day }];
    });
    const levels = new Map();
    await Promise.all(
        [...new Set(sealed.map((s) => s.day))].map(async (day) => {
            levels.set(day, await stateLevelOf(day));
        }),
    );
    const wanted = sealed.map((s) => ({ generator: s.generator, level: levels.get(s.day) }));
    const found = whole(
        await readStates(get, wanted, head),
        wanted.map((w) => w.generator.address),
    );
    return sealed.map(({ generator, sealedAt, day }) => {
        const at = found.get(generator.address);
        const { name, tags, cover } = readDocument(at.content);
        return {
            address: generator.address,
            name: name || generator.alias || generator.address,
            sealedAt,
            day,
            tagsAtCutoff: tags ?? [],
            creators: creatorsOf(at),
            cover,
        };
    });
}

/**
 * Every time somebody took over one of `addresses`, oldest first, after a block
 * when it is given. No other call moves the admin role.
 */
export function readHandovers(get, addresses, afterLevel = null) {
    const after = afterLevel === null ? "" : `&level.gt=${afterLevel}`;
    return pages(
        get,
        `/v1/operations/transactions?target.in=${addresses.join(",")}&entrypoint=accept_admin&status=applied${after}&sort.asc=id&select=target,sender,level,timestamp`,
    );
}

/**
 * Everyone who administered each generator from `startIso` to `endIso`, up to
 * block `level` when it is given. An artist who hands a piece over in the window
 * is still its artist.
 */
export async function readWindowAdmins(get, addresses, { startIso, endIso, level = null }) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    const out = new Map();
    await pool(chunks(addresses, GENERATORS_AT_ONCE), async (part) => {
        const [holders, calls] = await Promise.all([
            get(
                `/v1/contracts?address.in=${part.join(",")}&includeStorage=true&limit=${part.length}&select=${encodeURIComponent("address,storage.administrator as administrator")}`,
            ),
            readHandovers(get, part),
        ]);
        const now = new Map(holders?.map((h) => [h.address, h.administrator]));
        await pool(part, async (address) => {
            const handovers = calls.filter((c) => c.target?.address === address);
            const first = handovers[0];
            let holder = first
                ? await get(
                      `/v1/contracts/${address}/storage?level=${first.level - 1}&path=administrator`,
                  )
                : now.get(address);
            const admins = new Set();
            for (const { sender, timestamp, level: at } of handovers) {
                const ms = Date.parse(timestamp);
                if (ms >= endMs || (level !== null && at > level)) break;
                if (ms >= startMs) admins.add(holder);
                holder = sender?.address;
            }
            admins.add(holder);
            if (!first && typeof holder !== "string") {
                throw new Error(`TzKT did not say who holds ${address}`);
            }
            out.set(
                address,
                [...admins].filter((a) => typeof a === "string"),
            );
        });
    });
    return out;
}

/** Every storage a contract has had, newest first, `most` at the most. */
export async function readStorageHistory(get, address, most = ROWS_PAGE) {
    const out = [];
    for (;;) {
        const after = out.length > 0 ? `&lastId=${out[out.length - 1].id}` : "";
        const page = await get(
            `/v1/contracts/${address}/storage/history?limit=${GENERATORS_AT_ONCE}${after}`,
        );
        if (!Array.isArray(page)) throw new Error(`TzKT sent no history for ${address}`);
        out.push(...page);
        if (page.length < GENERATORS_AT_ONCE || out.length >= most) return out;
    }
}
