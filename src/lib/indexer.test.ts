/**
 * The indexer queries, run against the indexer.
 *
 * Every other test in this repository reads source text. That is enough to
 * stop a bug coming back and no use at all at catching a new one: a check that
 * `/v1/operations/${hash}` appears in `ops.ts` would have passed just as
 * happily for the URL that was wrong, because the check is written after the
 * URL and to match it.
 *
 * Two of those shipped. `/v1/operations/originations?hash=` has no `hash`
 * filter and returned the whole table, whose first row was offered an artist's
 * code. `?select=creator` on a contract is not supported either and returns the
 * whole record, whose own `address` is the contract being asked about, so every
 * real generator failed the check meant to protect it.
 *
 * Neither is a mistake in reasoning. TzKT answers 200 to a parameter it does
 * not implement and quietly ignores it, so the only way to know a filter
 * filters is to send it and count.
 *
 * Reads only. Nothing here signs anything or costs anything.
 *
 * Run: npx tsx src/lib/indexer.test.ts
 */

import { CONTRACTS, tzktApi } from "./config";

async function main() {
    // The app's own indexer, so this follows wherever it is pointed.
    const API = tzktApi();

    // The router comes from the environment, and CI has none. Falling back to
    // the shadownet one keeps this running with no configuration, which is the
    // only way a check like this actually runs.
    const ROUTER = CONTRACTS.router || "KT1LWD8kiuyVzkSUAHKVovw6ymsjHcKykADc";

    let failed = 0;
    function check(what: string, ok: boolean, why = "") {
        console.log(`  ${ok ? "ok  " : "FAIL"}   ${what}${ok || !why ? "" : `\n         ${why}`}`);
        if (!ok) failed++;
    }

    const get = (path: string) => fetch(`${API}${path}`).then((r) => r.json());

    console.log(`\nIndexer queries, against ${API}\n`);

    // --- the router, and a generator to ask about ------------------------------
    const routerStorage = (await get(`/v1/contracts/${ROUTER}/storage`)) as {
        factories?: string[];
        marketplace?: string;
    };
    check(
        "the router's storage carries the fields the app reads",
        Array.isArray(routerStorage.factories) && typeof routerStorage.marketplace === "string",
    );

    // Any factory with something to look at, not the head one. A new factory
    // is listed the moment the router points at it and has deployed nothing
    // yet, which took every check below down with it.
    let factory = "";
    let generator = "";
    for (const candidate of routerStorage.factories ?? []) {
        const made = (await get(
            `/v1/contracts?creator=${candidate}&select=address&limit=1`,
        )) as string[];
        if (made[0]) {
            factory = candidate;
            generator = made[0];
            break;
        }
    }
    check(
        "a generator exists to test against",
        Boolean(generator),
        `no factory of ${(routerStorage.factories ?? []).length} has deployed one`,
    );

    // --- a filter that is not implemented is ignored, not refused ---------------
    //
    // The bug, stated as a property. Every filtered query below must return fewer
    // rows than the same query unfiltered, or the filter did nothing.
    const allOriginations = (await get("/v1/operations/originations?limit=100")) as unknown[];
    const filteredByHash = (await get(
        "/v1/operations/originations?hash=oohi2V8gxzBuaVmxfXwQjfkoYTsjerwWZLtHb6M11vpiJwaGFnq&limit=100",
    )) as unknown[];
    check(
        "originations has no hash filter, and ignoring it returns everything",
        allOriginations.length === filteredByHash.length,
        "if this ever starts filtering, the endpoint gained support and this note is stale",
    );

    // --- so the operation group is where a hash is answered ---------------------
    const group = (await get(
        "/v1/operations/oohi2V8gxzBuaVmxfXwQjfkoYTsjerwWZLtHb6M11vpiJwaGFnq",
    )) as { type?: string; originatedContract?: { address?: string } }[];
    const originated = group.find((r) => r.type === "origination")?.originatedContract?.address;
    check(
        "an operation group names the contract it originated",
        originated === "KT1ANdSGAgSdNhBE266eRvGudyeCEGRNJMV3",
        `got ${originated ?? "nothing"}`,
    );

    // --- the creator, which provenance is decided on ---------------------------
    const contract = (await get(`/v1/contracts/${generator}`)) as {
        address?: string;
        creator?: { address?: string };
    };
    check(
        "a contract names its creator, and it is not itself",
        Boolean(contract.creator?.address) && contract.creator?.address !== contract.address,
        "reading the record's own address as the creator makes every generator foreign",
    );
    check(
        "the creator of a generator is a factory the router lists",
        (routerStorage.factories ?? []).includes(contract.creator?.address ?? ""),
    );

    const selected = (await get(`/v1/contracts/${generator}?select=creator`)) as Record<
        string,
        unknown
    >;
    check(
        "select is ignored on a single contract, so the whole record comes back",
        "address" in selected && "creator" in selected,
        "asking for one field and being handed the record is how the wrong field got read",
    );

    // --- generator storage, which publishing and rendering both depend on ------
    const storage = (await get(`/v1/contracts/${generator}/storage`)) as {
        art?: { code?: string; code_sealed?: boolean; code_hash?: string; code_encoding?: string };
    };
    check(
        "a generator's storage carries the art fields",
        typeof storage.art?.code === "string" &&
            typeof storage.art?.code_sealed === "boolean" &&
            typeof storage.art?.code_encoding === "string",
    );

    // src/lib/tzkt.ts, fetchOrigin. The page read: creator and storage together.
    const origin = (await get(
        `/v1/contracts?address.in=${generator}&includeStorage=true&limit=1`,
    )) as { address?: string; creator?: { address?: string }; storage?: unknown }[];
    check(
        "a contract read with its storage carries its creator beside it",
        origin.length === 1 &&
            origin[0].address === generator &&
            origin[0].creator?.address === contract.creator?.address,
    );
    check(
        "and that storage is what the storage endpoint answers",
        JSON.stringify(origin[0]?.storage) === JSON.stringify(storage),
    );

    // src/lib/tzkt.ts, fetchOriginators.
    const creators = (await get(
        `/v1/contracts?address.in=${generator},${ROUTER}&select=address,creator&limit=2`,
    )) as { address?: string; creator?: { address?: string } }[];
    check(
        "a list of contracts names each one's creator",
        creators.length === 2 &&
            creators.find((c) => c.address === generator)?.creator?.address ===
                contract.creator?.address,
    );

    const notAGenerator = (await get(`/v1/contracts/${ROUTER}/storage`)) as { art?: unknown };
    check(
        "a contract that is not a generator has no art to mistake for an empty one",
        notAGenerator.art === undefined,
    );

    // --- every filter the monorepo relies on, not just this package's -------
    //
    // `bot/` and `admin/` query the indexer too, and an audit that stopped at
    // `src/` is how a rule gets fixed in one place and left wrong in four.
    //
    // A filter is proved by narrowing. Comparing two capped queries proves
    // nothing: the first version of this reported `entrypoint=` broken because
    // both sides returned the limit.
    const count = async (path: string) => ((await get(path)) as unknown[]).length;

    const narrows = async (label: string, all: string, some: string) => {
        const [a, b] = [await count(all), await count(some)];
        check(`${label} narrows`, b < a || a === 0, `unfiltered ${a}, filtered ${b}`);
    };

    const gens = (await get(
        `/v1/contracts?creator.in=${(routerStorage.factories ?? []).join(",")}&select=address&limit=20`,
    )) as string[];

    // src/lib/tzkt.ts, src/lib/feed.ts
    await narrows(
        "tokens?contract.in",
        "/v1/tokens?select=id&limit=1000",
        `/v1/tokens?contract.in=${gens.join(",")}&select=id&limit=1000`,
    );
    // bot/stats.ts
    await narrows(
        "contracts?creator.in",
        "/v1/contracts?select=address&limit=1000",
        `/v1/contracts?creator.in=${(routerStorage.factories ?? []).join(",")}&select=address&limit=1000`,
    );
    // bot/feed.ts
    await narrows(
        "contracts/events?contract.in",
        "/v1/contracts/events?select=id&limit=1000",
        `/v1/contracts/events?contract.in=${gens.join(",")}&select=id&limit=1000`,
    );
    // bot/stats.ts, where a cap on both sides hides the answer, so this asks
    // for something that cannot exist instead.
    check(
        "transactions?entrypoint= narrows",
        (await count("/v1/operations/transactions?entrypoint=no_such_ep_xyz&select=id&limit=5")) ===
            0,
    );

    // src/lib/generator.ts
    const royalties = await get(`/v1/contracts/${generator}/storage?path=art.royalties`);
    check(
        "storage?path= returns the subtree and not the whole record",
        !(royalties && typeof royalties === "object" && "art" in (royalties as object)),
    );

    // src/lib/tzkt.ts, fetchCreators. A generator from a factory that predates
    // collaborations has no `collab` at all, and falling back to
    // `administrator` is the whole v1 compatibility path. The shape of the
    // "not there" answer is the thing to pin: 204 with an empty body, which
    // `res.ok` reports as success, so a reader calling `json()` on it throws
    // and a `catch` quietly turns a readable generator into an unreadable one.
    const collabRes = await fetch(`${API}/v1/contracts/${generator}/storage?path=collab`);
    check(
        "a storage path the contract does not have answers 204, which res.ok calls success",
        collabRes.status === 204 || collabRes.status === 200,
        `got ${collabRes.status}`,
    );
    if (collabRes.status === 204) {
        check("that 204 carries no body to parse", (await collabRes.text()) === "");
    }

    // src/lib/tzkt.ts, fetchGeneratorsNaming. Selecting a map-valued payload
    // field is how one wallet's collaborations are found without reading every
    // collection's storage. An ignored `select` would hand back whole event
    // rows, and the filter below it would then read `undefined` for every one
    // of them and quietly report that nobody has any.
    const deployEvents = (await get(
        `/v1/contracts/events?contract.in=${(routerStorage.factories ?? []).join(",")}&tag=deploy&select=payload.address,payload.creditable&limit=5`,
    )) as Record<string, unknown>[];
    check(
        "select= on an event payload returns those fields and not the whole row",
        !Array.isArray(deployEvents) || deployEvents.length === 0 || !("id" in deployEvents[0]),
        `got keys ${Object.keys(deployEvents?.[0] ?? {}).join(",")}`,
    );

    console.log(
        failed === 0
            ? "\n  every query the app relies on answers the way it is read\n"
            : `\n  ${failed} failed\n`,
    );
    process.exit(failed === 0 ? 0 : 1);
}

void main();
