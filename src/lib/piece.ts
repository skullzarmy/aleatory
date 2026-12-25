/**
 * One piece, assembled from chain state: the seed is the hash of the operation
 * that minted it, the parameters are in that same operation, and the code is
 * immutable in the generator's storage.
 */
import { CONTRACTS, ISOLATE_ORIGIN } from "./config";
import {
    fetchTokenUris,
    fetchToken,
    fetchOwner,
    fetchMintOperation,
    fetchGeneratorMeta,
    type TokenMetadata,
    type GeneratorMeta,
} from "./tzkt";
import { fetchProvider } from "./providers";
import { fetchGeneratorStorage } from "./router";
import { cacheWrap } from "./cache";
import { normalizeCollab } from "./collab";
import { MAX_GENERATOR_BYTES } from "./plan";
import {
    bytesToString,
    convertIpfsToGatewayUrl,
    GATEWAY_TIMEOUT_MS,
    ipfsImageUrl,
} from "@/utils/ipfs";

/** The shape of a generator's storage that this page reads. */
interface GeneratorStorage {
    administrator: string;
    template_version?: string;
    collab?: { shares: Record<string, string>; confirmed: string[] };
    art: {
        code: string;
        code_encoding: string;
        code_uri: string;
        code_hash: string;
        royalties: Record<string, string>;
        pending_metadata: string;
    };
    sale: { price: string; edition_size: string; paused: boolean };
    next_token_id: string;
}

export interface Piece {
    contract: string;
    tokenId: string;
    name: string;
    description?: string;
    generatorName?: string;
    /** Who the generator credits. One name for a solo generator. */
    artists: string[];
    owner?: string;
    /** The buy operation hash. This is the seed. */
    seed?: string;
    mintedAt?: string;
    /** Canonical JSON of the collector's chosen parameters. */
    params?: string;
    /** The source, decoded from storage. Empty when it is a pointer. */
    code: string;
    codeUri: string;
    codeHash: string;
    /**
     * Whether `code` hashes to `codeHash`. False means the bytes here are not
     * the bytes the artist published, which for a pointer means the gateway.
     */
    codeVerified: boolean;
    editionSize: number;
    minted: number;
    /** Rendered image, once a provider has published one. */
    imageUrl?: string;
    /** The provider that rendered it, when the document says. */
    provider?: string;
    /** The provider's own declared name, when it has one. */
    providerName?: string;
    /** Live render of the generator, always available. */
    renderUrl?: string;
    pending: boolean;
    royalties: { address: string; bps: number }[];
    metadata?: TokenMetadata;
}

/**
 * The generator, decoded, from contract storage. `identity` is the normal case;
 * `gzip` is for a generator that would not otherwise fit one operation, and the
 * size it unpacks to is whatever its author wrote, so it is read up to a ceiling.
 */
export async function decodeCode(hex: string, encoding: string): Promise<string> {
    const clean = hex.replace(/^0x/, "");
    if (clean.length === 0) return "";
    // parseInt("ip", 16) is NaN and Uint8Array turns NaN into 0, so unchecked
    // input decodes to zero-filled garbage rather than failing.
    if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return "";
    const bytes = new Uint8Array((clean.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)));
    if (encoding !== "gzip") return new TextDecoder().decode(bytes);
    const stream = new Blob([bytes as unknown as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));
    return readText(stream, MAX_GENERATOR_BYTES);
}

/** A stream as text, given up on once it passes `max` bytes. */
async function readText(stream: ReadableStream<Uint8Array>, max: number): Promise<string> {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + decoder.decode();
        bytes += value.byteLength;
        if (bytes > max) {
            await reader.cancel().catch(() => {});
            throw new Error(`the source unpacks past ${max} bytes`);
        }
        text += decoder.decode(value, { stream: true });
    }
}

/** ALEATORY-001 §9.2, the check a viewer makes for the same reason a renderer does. */
export async function sourceMatches(code: string, codeHashHex: string): Promise<boolean> {
    const want = codeHashHex.replace(/^0x/, "").toLowerCase();
    if (!code || !/^[0-9a-f]{64}$/.test(want)) return false;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code));
    return (
        [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("") === want
    );
}

export function renderUrl(codeUri: string, seed?: string, params?: string): string {
    const u = new URL("/render", ISOLATE_ORIGIN);
    u.searchParams.set("code", codeUri);
    if (seed) u.searchParams.set("seed", seed);
    if (params) u.searchParams.set("params", params);
    return u.toString();
}

/**
 * Null when the indexer has no such token, or its contract is not a generator
 * our factories made. Throws when a read the page cannot stand without fails: the mint operation holds the seed and storage holds the
 * code, and a null for either reads as a piece still arriving.
 */
export async function fetchPiece(contract: string, tokenId: string): Promise<Piece | null> {
    return cacheWrap<Piece | null>(
        `piece:${contract}:${tokenId}`,
        async () => fetchPieceLive(contract, tokenId),
        {
            freshMs: 20_000,
            l1Ms: 10_000,
            // Never serve a missing, seedless, or unrendered snapshot to the poll that exists to catch it ending.
            staleOk: (piece) => Boolean(piece?.seed && !piece.pending),
        },
    );
}

async function fetchPieceLive(contract: string, tokenId: string): Promise<Piece | null> {
    const token = await fetchToken(contract, tokenId);
    if (!token) return null;

    const [owner, mint, storage, generatorMeta] = await Promise.all([
        fetchOwner(contract, tokenId).catch(() => null),
        fetchMintOperation(contract, tokenId),
        fetchGeneratorStorage<GeneratorStorage>(contract),
        fetchGeneratorMeta(contract).catch((): GeneratorMeta => ({})),
    ]);
    if (!storage) return null;

    // The token's own metadata pointer, off chain state, which is what decides
    // whether a piece has been rendered. The provider's queue rule is the same
    // comparison, so the site and the daemon cannot disagree.
    const tokenUri = (await fetchTokenUris(contract).catch(() => new Map<string, string>())).get(
        tokenId,
    );
    const pendingDoc = bytesToString(storage.art.pending_metadata);
    const isRenderedOnChain = Boolean(tokenUri && pendingDoc && tokenUri !== pendingDoc);

    let m = token.metadata;
    // If TzKT is missing display metadata, or if the contract points to a rendered
    // metadata URI that TzKT has not indexed yet (missing aleaProvider), fetch the
    // token's current metadata URI directly.
    const needsFetch =
        (!m?.displayUri && !m?.thumbnailUri) || (isRenderedOnChain && !m?.aleaProvider);
    if (needsFetch) {
        const uri = tokenUri;
        if (uri?.startsWith("ipfs://")) {
            m =
                (await fetch(convertIpfsToGatewayUrl(uri), {
                    next: { revalidate: 300 },
                    signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
                })
                    .then((r) => (r.ok ? (r.json() as Promise<typeof m>) : null))
                    .catch(() => null)) ?? m;
        }
    }
    // sp.string on chain, so it needs no decoding. `pending_metadata` below is
    // sp.bytes and does.
    const codeUri = storage.art.code_uri;
    const code = await decodeCode(storage.art.code, storage.art.code_encoding).catch(() => "");

    const royalties = Object.entries(storage.art.royalties).map(([address, bps]) => ({
        address,
        bps: parseInt(String(bps), 10),
    }));

    const isRendered = isRenderedOnChain && Boolean(m?.aleaProvider);
    // A pending document carries the generator's cover as its displayUri.
    // When rendered on chain, remain pending until the rendered metadata document
    // itself has resolved, preventing the placeholder cover from being displayed
    // or cached as the finished piece.
    const pending = isRenderedOnChain
        ? !isRendered
        : pendingDoc.length > 0 && tokenUri
          ? tokenUri === pendingDoc
          : !m?.displayUri && !m?.thumbnailUri;

    const display = pending ? undefined : m?.displayUri || m?.thumbnailUri;
    const edition = `#${Number(tokenId) + 1}`;

    // The pending document is one CID shared by every unrevealed token, so its
    // `name` is the generator's. Built here in the form the real document
    // uses, so the name does not change when the render lands. Falling back to
    // `token.contract.alias` alone left most pieces showing a raw address:
    // that's TzKT's own alias, set only for contracts it happens to know,
    // never for a generator. The generator's own declared name, the same
    // source the generator page and its card read, resolves every one of them.
    const generatorName =
        (pending ? m?.name : undefined) ?? generatorMeta.name ?? token.contract.alias;
    const name = pending
        ? `${generatorName ?? "Untitled generator"} ${edition}`
        : m?.name || edition;

    // Not known until `m` resolves above, so this cannot join the first
    // Promise.all with the rest of the page's independent reads.
    const providerName = m?.aleaProvider
        ? (await fetchProvider(m.aleaProvider).catch(() => null))?.name
        : undefined;

    return {
        contract,
        tokenId,
        name,
        description: m?.description,
        generatorName,
        artists: normalizeCollab(storage).collab.confirmed,
        owner: owner ?? undefined,
        seed: mint?.hash,
        mintedAt: mint?.timestamp ?? token.firstTime,
        // The operation the collector signed, ahead of the document a provider
        // writes later. Only the first exists in the minutes after a mint; only
        // the second survives an indexer that has forgotten the mint.
        params: mint?.params || m?.aleaParams,
        code,
        codeUri,
        codeHash: storage.art.code_hash ?? "",
        codeVerified: await sourceMatches(code, storage.art.code_hash ?? ""),
        editionSize: parseInt(storage.sale.edition_size, 10),
        minted: parseInt(storage.next_token_id, 10),
        imageUrl: display ? ipfsImageUrl(display) : undefined,
        provider: m?.aleaProvider,
        providerName,
        renderUrl: codeUri
            ? renderUrl(codeUri, mint?.hash, mint?.params || m?.aleaParams)
            : undefined,
        pending,
        royalties,
        metadata: m,
    };
}
