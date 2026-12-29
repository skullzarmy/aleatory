/**
 * Which contracts the site presents as generators: the ones the router's
 * factories made. An indexer that fails is an outage, and has to stay
 * distinguishable from a contract that is not ours.
 *
 * Runs the readers the pages call against a stubbed indexer.
 *
 * Run: npx tsx src/lib/origin.test.ts
 */
import { gzipSync } from "node:zlib";

const address = (name: string) => `KT1${name.padEnd(33, "x")}`;
const ROUTER = address("Router");
const MARKET = address("Market");
const FACTORY = address("Factory");
const RETIRED = address("RetiredFactory");
const ARTIST = `tz1${"a".repeat(33)}`;

process.env.NEXT_PUBLIC_ROUTER_ADDRESS = ROUTER;
process.env.NEXT_PUBLIC_FACTORY_ADDRESS = "";
process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS = "";
delete process.env.UPSTASH_REDIS_REST_URL;

let failures = 0;
function check(name: string, ok: boolean, detail?: string) {
    if (ok) {
        console.log(`  ok   ${name}`);
    } else {
        failures++;
        console.log(`  FAIL ${name}${detail ? `: ${detail}` : ""}`);
    }
}

const hex = (text: string) => Buffer.from(text, "utf8").toString("hex");

const storage = {
    administrator: ARTIST,
    next_token_id: "1",
    art: {
        code: hex("<p>art</p>"),
        code_encoding: "identity",
        code_uri: "",
        code_sealed: true,
        code_hash: "",
        royalties: {},
        pending_metadata: hex("ipfs://pending"),
    },
    sale: { price: "1000000", edition_size: "10", paused: false },
    render: { provider: "", render_gas: "0", resolver: "", trust_resolver: false },
};

/** Who made each contract the stub knows. */
const MADE_BY: Record<string, string> = {
    [address("Ours")]: FACTORY,
    [address("Older")]: RETIRED,
    [address("Foreign")]: ARTIST,
    [address("Dropped")]: FACTORY,
    [address("Seen")]: FACTORY,
    [address("Listed")]: FACTORY,
    [address("LateListed")]: FACTORY,
};

let down: "none" | "contracts" | "router" = "none";
let listed: string[] = [];
/** On chain, and not yet in the indexer. */
let unread = "";

/** 403 fails at once. The statuses worth retrying are covered in tzkt.ts. */
const refused = () => new Response("", { status: 403 });

globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const path = url.pathname;
    if (path.includes("/context/contracts/")) {
        return new Response("", { status: path.includes(unread || "none") ? 200 : 404 });
    }
    if (path === `/v1/contracts/${ROUTER}/storage`) {
        if (down === "router") return refused();
        return Response.json({ factories: [FACTORY, RETIRED], marketplace: MARKET });
    }
    if (path === "/v1/contracts" && url.searchParams.has("address.in")) {
        if (down === "contracts") return refused();
        const wanted = (url.searchParams.get("address.in") ?? "").split(",");
        return Response.json(
            wanted
                .filter((a) => a in MADE_BY)
                .map((a) => ({
                    address: a,
                    creator: { address: MADE_BY[a] },
                    ...(url.searchParams.get("includeStorage") === "true" && { storage }),
                })),
        );
    }
    if (path === `/v1/contracts/${MARKET}/bigmaps/listings/keys`) {
        return Response.json(
            listed.map((collection, i) => ({
                key: String(i),
                active: true,
                value: { seller: ARTIST, collection, token_id: "0", price: "1", fee_bps: "0" },
            })),
        );
    }
    if (path === "/v1/tokens") {
        const contract = url.searchParams.get("contract");
        return Response.json([{ id: 1, contract: { address: contract }, tokenId: "0" }]);
    }
    if (path.startsWith("/v1/") && !path.includes("/bigmaps/metadata/")) return Response.json([]);
    return new Response(null, { status: 204 });
}) as typeof fetch;

const outcome = (read: Promise<unknown>) =>
    read.then(
        (value) => (value === null ? "absent" : "shown"),
        () => "unreadable",
    );

async function run() {
    const { fetchGenerator } = await import("./generator");
    const { isSettling } = await import("./router");
    const { fetchPiece, decodeCode } = await import("./piece");
    const { fetchListingPage } = await import("./market");
    const { resetRedisClientForTesting: clearCache } = await import("./cache");
    const { MAX_GENERATOR_BYTES } = await import("./plan");

    const expect = async (what: string, name: string, wanted: string) => {
        const generator = await outcome(fetchGenerator(address(name)));
        check(`${what}: the generator is ${wanted}`, generator === wanted, `got ${generator}`);
        const piece = await outcome(fetchPiece(address(name), "0"));
        check(`${what}: its piece is ${wanted}`, piece === wanted, `got ${piece}`);
    };

    console.log("\nWhat is presented as a generator\n");
    await expect("made by the current factory", "Ours", "shown");
    await expect("made by a retired factory", "Older", "shown");
    await expect("made by anything else", "Foreign", "absent");
    await expect("no such contract", "Nothing", "absent");

    console.log("\nWhat reads as settling when it is not a generator yet\n");
    unread = address("Fresh");
    for (const [name, wanted] of [
        ["Fresh", true],
        ["Ours", true],
        ["Foreign", false],
        ["Nothing", false],
    ] as const) {
        const got = await isSettling(address(name));
        check(`${name}: ${wanted ? "settling" : "not a generator"}`, got === wanted, `got ${got}`);
    }
    check("a wallet is not a generator", !(await isSettling(ARTIST)));

    console.log("\nWhen the indexer fails\n");
    down = "contracts";
    await expect("the contract cannot be read", "Dropped", "unreadable");
    down = "none";
    await expect("seen before", "Seen", "shown");
    clearCache();
    down = "contracts";
    await expect("seen before, then the contract cannot be read", "Seen", "shown");
    clearCache();
    down = "router";
    await expect("the router cannot be read", "Ours", "unreadable");
    down = "none";
    clearCache();

    console.log("\nThe market\n");
    const market = () =>
        fetchListingPage().then(
            (page) => page.listings.map((l) => l.generator).sort(),
            () => "unreadable",
        );
    listed = [address("Listed"), address("Foreign"), address("Older")];
    const want = JSON.stringify([address("Listed"), address("Older")].sort());
    const shown = JSON.stringify(await market());
    check("lists our generators' pieces, retired factories included", shown === want, shown);

    clearCache();
    down = "contracts";
    const held = JSON.stringify(await market());
    check("keeps them when a contract it has read before cannot be read again", held === want);

    clearCache();
    listed = [address("Listed"), address("LateListed")];
    const lost = await market();
    check("is unreadable, never short, when a new listing cannot be placed", lost === "unreadable");
    down = "none";

    console.log("\nSource size\n");
    const gz = (text: string) => gzipSync(text).toString("hex");
    const accented = "<p>é✓</p>".repeat(20_000);
    check("gzip source decodes whole", (await decodeCode(gz(accented), "gzip")) === accented);
    const full = " ".repeat(MAX_GENERATOR_BYTES);
    check("source at the ceiling decodes", (await decodeCode(gz(full), "gzip")) === full);
    const past = await outcome(decodeCode(gz(`${full} `), "gzip"));
    check("source past the ceiling is refused", past === "unreadable", `got ${past}`);

    if (failures > 0) {
        console.error(`\n${failures} failed\n`);
        process.exit(1);
    }
    console.log("\nAll origin checks passed\n");
    process.exit(0);
}

run().catch((e) => {
    console.error(e);
    process.exit(1);
});
