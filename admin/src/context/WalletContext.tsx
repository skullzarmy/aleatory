"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import type { DAppClient } from "@tezos-x/octez.connect-sdk";
import { BRAND, NETWORK, RPC_URL } from "@/lib/config";

/**
 * The operator's own wallet. Smaller than the public site's: one user, here to
 * sign administrative calls. The SDK still loads lazily, because most visits
 * are to look at numbers.
 */
type SDKModule = typeof import("@tezos-x/octez.connect-sdk");

let sdkPromise: Promise<SDKModule> | null = null;
function loadSDK(): Promise<SDKModule> {
    if (!sdkPromise) sdkPromise = import("@tezos-x/octez.connect-sdk");
    return sdkPromise;
}

/**
 * The network handed to the SDK, named by the SDK's own `NetworkType` for the
 * chain. The connect dialog looks a web wallet's address up as
 * `links[network.type]`, and no wallet publishes a `custom` entry, so CUSTOM
 * resolves to `links.mainnet` and sends a shadownet operator to the mainnet
 * wallet.
 */
function buildNetwork(sdk: SDKModule) {
    return {
        type: NETWORK === "mainnet" ? sdk.NetworkType.MAINNET : sdk.NetworkType.SHADOWNET,
        rpcUrl: RPC_URL[NETWORK],
    };
}

/**
 * Which wallets fill the four slots the dialog offers before "Show more", on
 * shadownet. The SDK defaults to ["kukai", "temple", "plenty", "umami"], and
 * no wallet in the registry has a key beginning "plenty", so that slot falls
 * through to the first of the remainder in alphabetical order, which is
 * AirGap. AirGap resolves no network configuration for shadownet, so a
 * visitor who picks it reaches a wallet that cannot complete the connection.
 * Naming a fourth wallet that works there leaves AirGap reachable under "Show
 * more". Mainnet is a network every wallet in the registry resolves, so there
 * the SDK's own default stands and AirGap gets one of the four slots back.
 */
const FEATURED_WALLETS =
    NETWORK === "mainnet" ? undefined : ["kukai", "temple", "umami", "metamask"];

/**
 * The in-flight build, not just the built client: two callers racing
 * `getClient()` before either's `await` resolves both see no client yet and
 * each construct their own, the SDK's own "multiple Client instances"
 * warning. Caching the promise itself means the second caller awaits the
 * first's construction instead of starting a second one.
 */
let clientPromise: Promise<DAppClient> | null = null;
let onActiveAccount: ((address: string | null) => void) | null = null;
let onSessionError: ((message: string | null) => void) | null = null;
let pinnedAddress: string | null = null;
let allowAccountChange = false;

/**
 * Is this session on the network this console is pointed at? The contract
 * addresses do not exist on another chain, so signing there is rejected in a
 * way that reads as a broken deployment.
 */
function matchesNetwork(account: { network?: { type?: string } } | null): boolean {
    if (!account?.network) return false;
    // The named type identifies the chain on its own, so the RPC is not
    // compared: a wallet is free to report the node it actually used.
    return (account.network.type ?? "").toLowerCase() === NETWORK;
}

/**
 * Wait for the SDK's own IndexedDB to finish opening.
 *
 * `IndexedDBStorage` assigns its handle in a `.then`, so for the first moments
 * `this.db` is undefined and `transaction()` rejects with "<name> not found",
 * blaming a missing object store for a database that has not opened. The client
 * writes metrics on `requestPermissions` before checking whether metrics are
 * enabled, so connecting fast enough after load fails over a statistic nobody
 * asked for.
 *
 * Retried, not slept on: it usually passes first time, and the bound means a
 * broken IndexedDB costs a second.
 */
async function warmStorage(c: DAppClient): Promise<void> {
    const store = (c as unknown as { beaconIDB?: { getAllKeys?: (s: string) => Promise<unknown> } })
        .beaconIDB;
    if (!store?.getAllKeys) return;
    for (let i = 0; i < 20; i++) {
        try {
            await store.getAllKeys("metrics");
            return;
        } catch {
            await new Promise((r) => setTimeout(r, 50));
        }
    }
}

async function getClient(): Promise<DAppClient> {
    if (!clientPromise) {
        clientPromise = buildClient().catch((e) => {
            clientPromise = null;
            throw e;
        });
    }
    return clientPromise;
}

async function buildClient(): Promise<DAppClient> {
    const sdk = await loadSDK();
    const c = new sdk.DAppClient({
        name: BRAND.name,
        description: BRAND.description,
        iconUrl: `${window.location.origin}/favicon.svg`,
        appUrl: window.location.origin,
        network: buildNetwork(sdk),
        featuredWallets: FEATURED_WALLETS,
    });
    await c.subscribeToEvent(sdk.BeaconEvent.ACTIVE_ACCOUNT_SET, (account) => {
        const next = account && matchesNetwork(account) ? account.address : null;
        if (next && !allowAccountChange && pinnedAddress !== null && next !== pinnedAddress) {
            pinnedAddress = null;
            onActiveAccount?.(null);
            onSessionError?.("Wallet account changed unexpectedly. Reconnect to continue.");
            void resetClient(c);
            return;
        }
        pinnedAddress = next;
        onActiveAccount?.(next);
    });
    await warmStorage(c);
    return c;
}

function clearStoredSession(): void {
    try {
        const drop: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && (k.startsWith("beacon:") || k.startsWith("wc@2:"))) drop.push(k);
        }
        for (const k of drop) localStorage.removeItem(k);
    } catch {
        /* storage blocked */
    }
}

/**
 * Drop a session and start over with a clean client. Clearing the active
 * account on its own leaves the transport and peer in place, so the next
 * request talks to a dead link and falls back to the P2P relay, which answers
 * "no server responded" instead of opening the wallet.
 */
async function resetClient(c: DAppClient): Promise<void> {
    pinnedAddress = null;
    try {
        await c.clearActiveAccount();
    } catch {
        /* already gone */
    }
    try {
        await (c as unknown as { destroy?: () => Promise<void> }).destroy?.();
    } catch {
        /* older SDKs have no destroy */
    }
    clearStoredSession();
    clientPromise = null;
}

interface WalletState {
    address: string | null;
    publicKey: string | null;
    connecting: boolean;
    error: string | null;
    connect: () => Promise<void>;
    disconnect: () => Promise<void>;
    getClient: () => Promise<DAppClient>;
    signText: (message: string) => Promise<{
        address: string;
        publicKey: string;
        signature: string;
        payloadHex: string;
    }>;
    sendBatchTransfers: (
        transfers: ReadonlyArray<{ to: string; amountMutez: number }>,
    ) => Promise<string>;
}

/** Encodes a UTF-8 message into standard Tezos Micheline bytes (05 01 + 4-byte len + bytes). */
export function encodeMichelineMessage(message: string): string {
    const bytes = new TextEncoder().encode(message);
    const lenHex = bytes.length.toString(16).padStart(8, "0");
    let bodyHex = "";
    for (const b of bytes) {
        bodyHex += b.toString(16).padStart(2, "0");
    }
    return `0501${lenHex}${bodyHex}`;
}

const WalletContext = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
    const [address, setAddress] = useState<string | null>(null);
    const [publicKey, setPublicKey] = useState<string | null>(null);
    const [connecting, setConnecting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        onActiveAccount = setAddress;
        onSessionError = setError;
        return () => {
            onActiveAccount = null;
            onSessionError = null;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const hasSession = (() => {
            try {
                for (let i = 0; i < localStorage.length; i++) {
                    if (localStorage.key(i)?.startsWith("beacon:")) return true;
                }
            } catch {
                /* storage blocked */
            }
            return false;
        })();
        if (!hasSession) return;

        void (async () => {
            try {
                const c = await getClient();
                const account = await c.getActiveAccount();
                if (account && !matchesNetwork(account)) {
                    // Someone else's session, or one from before a network
                    // change. Left in place it is found again on every connect.
                    await resetClient(c);
                    if (!cancelled) setAddress(null);
                    return;
                }
                pinnedAddress = account?.address ?? null;
                if (!cancelled) {
                    setAddress(pinnedAddress);
                    setPublicKey(account?.publicKey ?? null);
                }
            } catch {
                /* a broken session behaves as no session */
            }
        })();

        return () => {
            cancelled = true;
        };
    }, []);

    const connect = useCallback(async () => {
        setConnecting(true);
        setError(null);
        try {
            const c = await getClient();
            const existing = await c.getActiveAccount();
            if (existing && matchesNetwork(existing)) {
                pinnedAddress = existing.address;
                setAddress(existing.address);
                return;
            }
            let active = c;
            if (existing) {
                // Connected to the wrong chain, so ask again.
                await resetClient(c);
                active = await getClient();
            }
            allowAccountChange = true;
            try {
                const sdk = await loadSDK();
                try {
                    await active.requestPermissions({
                        scopes: [sdk.PermissionScope.OPERATION_REQUEST, sdk.PermissionScope.SIGN],
                    });
                } catch (e) {
                    // Some of what this rejects with is bookkeeping the SDK does
                    // alongside the request, so ask whether an account arrived.
                    const account = await active.getActiveAccount().catch(() => null);
                    if (!account) throw e;
                }
                const account = await active.getActiveAccount();
                const next = account && matchesNetwork(account) ? account.address : null;
                pinnedAddress = next;
                setAddress(next);
                setPublicKey(account?.publicKey ?? null);
            } finally {
                allowAccountChange = false;
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not connect");
        } finally {
            setConnecting(false);
        }
    }, []);

    const disconnect = useCallback(async () => {
        try {
            if (clientPromise) {
                const c = await clientPromise;
                await resetClient(c);
            } else {
                clearStoredSession();
            }
        } catch {
            clearStoredSession();
        }
        pinnedAddress = null;
        setAddress(null);
        setPublicKey(null);
    }, []);

    const signText = useCallback(
        async (message: string) => {
            const sdk = await loadSDK();
            const client = await getClient();
            let account = await client.getActiveAccount();
            if (!account || !matchesNetwork(account)) {
                await connect();
                account = await client.getActiveAccount();
            }
            if (!account?.address || !account.publicKey) {
                throw new Error("Connect a wallet before signing.");
            }
            const payloadHex = encodeMichelineMessage(message);
            const res = await client.requestSignPayload({
                signingType: sdk.SigningType.MICHELINE,
                payload: payloadHex,
                sourceAddress: account.address,
            });
            return {
                address: account.address,
                publicKey: account.publicKey,
                signature: res.signature,
                payloadHex,
            };
        },
        [connect],
    );

    const sendBatchTransfers = useCallback(
        async (transfers: ReadonlyArray<{ to: string; amountMutez: number }>) => {
            if (transfers.length === 0) throw new Error("No transfers to sign.");
            const sdk = await loadSDK();
            const client = await getClient();
            let account = await client.getActiveAccount();
            if (!account || !matchesNetwork(account)) {
                await connect();
                account = await client.getActiveAccount();
            }
            if (!account?.address) {
                throw new Error("Connect a wallet before signing a payout batch.");
            }
            const { TezosToolkit } = await import("@taquito/taquito");
            const tezos = new TezosToolkit(RPC_URL[NETWORK]);
            // Validate transfer batch structure through Taquito before handing to octez.connect.
            const batch = tezos.wallet.batch();
            for (const t of transfers) {
                batch.withTransfer({
                    to: t.to,
                    amount: t.amountMutez,
                    mutez: true,
                });
            }
            const operationDetails = transfers.map((t) => ({
                kind: sdk.TezosOperationType
                    .TRANSACTION as typeof sdk.TezosOperationType.TRANSACTION,
                destination: t.to,
                amount: String(t.amountMutez),
            }));
            void batch;
            const res = await client.requestOperation({ operationDetails });
            return res.transactionHash;
        },
        [connect],
    );

    const value = useMemo<WalletState>(
        () => ({
            address,
            publicKey,
            connecting,
            error,
            connect,
            disconnect,
            getClient,
            signText,
            sendBatchTransfers,
        }),
        [address, publicKey, connecting, error, connect, disconnect, signText, sendBatchTransfers],
    );

    return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletState {
    const ctx = useContext(WalletContext);
    if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
    return ctx;
}
