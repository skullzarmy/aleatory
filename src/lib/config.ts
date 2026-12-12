/**
 * Every brand string and every chain address, so a fork, a rename or a redeploy
 * is a one-file change. Nothing else hardcodes a name, a domain or a KT1.
 */

export const BRAND = {
    name: "Aleatory",
    tagline: "Fully on-chain generative art on Tezos",
    description:
        "A generator is code, published once and never changed. A piece is that code plus a seed, fixed at the moment it was minted.",
    url: process.env.NEXT_PUBLIC_SITE_URL || "https://aleatory.art",
    repo: "https://github.com/skullzarmy/aleatory",
    discord: "https://discord.gg/TMCAcGgY5N",
    x: "https://x.com/AleatoryArt",
    bluesky: "https://bsky.app/profile/aleatory.art",
    tezcity: "https://tezcity.com/u/aleatory.art",
    tezcityHandle: "@aleatory.art",
} as const;

/** Home page configuration. Leave `heroGenerator` empty to feature the top live generator of the last 30 days. */
export const HOME = {
    heroGenerator: "",
} as const;

export type Network = "shadownet" | "mainnet";

export const NETWORK: Network = (process.env.NEXT_PUBLIC_TEZOS_NETWORK as Network) || "shadownet";

const rawMaintenance = process.env.NEXT_PUBLIC_MAINTENANCE_WINDOW?.trim().toLowerCase();
export const MAINTENANCE_WINDOW =
    Boolean(rawMaintenance) && !["0", "false", "no", "off"].includes(rawMaintenance ?? "");

export const TZKT_API: Record<Network, string> = {
    shadownet: "https://api.shadownet.tzkt.io",
    mainnet: "https://api.tzkt.io",
};

export const TZKT_UI: Record<Network, string> = {
    shadownet: "https://shadownet.tzkt.io",
    mainnet: "https://tzkt.io",
};

/** The node reads go through: protocol constants, contract types, estimation. */
export const RPC: Record<Network, string> = {
    shadownet: "https://rpc.tzkt.io/shadownet",
    mainnet: "https://rpc.tzkt.io/mainnet",
};

export const rpcUrl = () => RPC[NETWORK];

/**
 * Where this network's own frontend lives. `BRAND.url` falls back to
 * production whenever `NEXT_PUBLIC_SITE_URL` is unset, which it is on every
 * deploy that hasn't set it explicitly, so anything written on chain that
 * should point back at the site serving the network it was written on
 * (a generator's `homepage`, for instance) reads this instead.
 */
export const SITE_URL: Record<Network, string> = {
    shadownet: "https://shadownet.aleatory.art",
    mainnet: "https://aleatory.art",
};

export const siteUrl = () => SITE_URL[NETWORK];

export const OBJKT_URL: Record<Network, string> = {
    shadownet: "https://shadownet.objkt.com",
    mainnet: "https://objkt.com",
};

/** A collection's own management page on objkt, where an artist sets the fields their contract metadata can't carry: a logo, a banner, a category, and the token link below. */
export const objktManageLink = (contract: string) =>
    `${OBJKT_URL[NETWORK]}/collections/${contract}/manage`;

/**
 * The template to paste into objkt's own "Token link" field, so a token's
 * page there carries a link back to its page here. `:id` is objkt's own
 * placeholder, substituted with the token's id; the collection is already
 * fixed by which collection's settings this is pasted into, so nothing here
 * names it.
 */
export const objktTokenLinkTemplate = (contract: string) => `${siteUrl()}/piece/${contract}/:id`;

export const COLLEKT_URL = "https://collekt.fafolab.xyz";

export const collektGeneratorUrl = (contract: string, embed = false) =>
    `${COLLEKT_URL}/collection/${contract}?aleatory=true${embed ? "&embed=true" : ""}`;

export const collektPieceUrl = (contract: string, tokenId: string, embed = false) =>
    `${COLLEKT_URL}/collection/${contract}?token=${tokenId}&aleatory=true${embed ? "&embed=true" : ""}`;

export const collektGalleryUrl = (address: string, embed = false) =>
    `${COLLEKT_URL}/gallery/${address}${embed ? "?embed=true" : ""}`;

/**
 * Contract addresses. `router` is the only one that has to be set; the rest are
 * read from it on chain by `lib/router.ts`. Setting one of the others overrides
 * that, which lets a fork point at its own contracts without a router.
 */
export const CONTRACTS = {
    router: process.env.NEXT_PUBLIC_ROUTER_ADDRESS || "",
    factory: process.env.NEXT_PUBLIC_FACTORY_ADDRESS || "",
    marketplace: process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS || "",
    registry: process.env.NEXT_PUBLIC_REGISTRY_ADDRESS || "",
    resolver: process.env.NEXT_PUBLIC_RESOLVER_ADDRESS || "",
} as const;

/**
 * Artist code renders here, never on this origin. Generator JavaScript is
 * untrusted, and same origin would give it reach into wallet state and session
 * storage. See docs/architecture.md §10.
 */
export const ISOLATE_ORIGIN =
    process.env.NEXT_PUBLIC_ISOLATE_ORIGIN || "https://isolated.aleatory.art";

export const tzktApi = () => TZKT_API[NETWORK];
export const tzktLink = (hashOrAddress: string) => `${TZKT_UI[NETWORK]}/${hashOrAddress}`;
