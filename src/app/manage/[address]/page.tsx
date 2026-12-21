"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useWallet } from "@/context/WalletContext";
import { fetchGenerator, type Generator } from "@/lib/generator";
import { fetchProviders, type Provider } from "@/lib/providers";
import { fetchRawContent, hasEntrypoint } from "@/lib/tzkt";
import {
    authorsAreStale,
    missingTzipFields,
    patchAuthors,
    patchTags,
    patchTzipFields,
} from "@/lib/tzip";
import { cleanTags } from "@provider/metadata";
import { TagInput } from "@/components/studio/TagInput";
import { useLive } from "@/components/LiveRefresh";
import { tzktLink, objktManageLink, objktTokenLinkTemplate } from "@/lib/config";
import { AccountLink } from "@/components/account/AccountLink";
import { CopyField } from "@/components/CopyField";
import { formatTez, parseTez, shortAddress } from "@/lib/utils";
import {
    pushContent,
    setEditionSize,
    setPaused,
    setPrice,
    setProvider,
    setTrustResolver,
} from "@/lib/ops";

// Every control writes to the contract, then re-reads the chain rather than assuming
// the write landed. The contract enforces its own rules here too: edition size only
// shrinks, and a provider whose price moved above the ceiling fails the call.
export default function ManageGeneratorPage({ params }: { params: Promise<{ address: string }> }) {
    const { address: contract } = use(params);
    const { address: wallet, getClient, connect } = useWallet();
    const [generator, setGenerator] = useState<Generator | null | undefined>(undefined);
    const [providers, setProviders] = useState<Provider[]>([]);
    const [content, setContent] = useState<Record<string, unknown> | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [note, setNote] = useState<{ kind: "ok" | "bad"; text: string } | null>(null);

    const reload = useCallback(async () => {
        setGenerator(await fetchGenerator(contract).catch(() => null));
        const supportsTzip = await hasEntrypoint(contract, "set_metadata").catch(() => false);
        setContent(supportsTzip ? await fetchRawContent(contract).catch(() => null) : null);
    }, [contract]);

    useEffect(() => {
        void reload();
        void fetchProviders()
            .then(setProviders)
            .catch(() => setProviders([]));
    }, [reload]);

    // A write from another tab, or a provider finishing a render, changes what
    // the controls below should say.
    useLive(() => void reload(), 30);

    /** Send one write, then re-read the chain. */
    async function run(
        id: string,
        fn: (client: Awaited<ReturnType<typeof getClient>>) => Promise<{ hash: string }>,
    ) {
        setBusy(id);
        setNote(null);
        try {
            const client = await getClient();
            const { hash } = await fn(client);
            setNote({ kind: "ok", text: `Signed. ${hash.slice(0, 12)}…` });
            await reload();
        } catch (e) {
            setNote({
                kind: "bad",
                text: e instanceof Error ? e.message : "Your wallet cancelled that.",
            });
        } finally {
            setBusy(null);
        }
    }

    if (generator === undefined) {
        return (
            <p className="mx-auto max-w-2xl px-4 py-8 text-sm text-muted-foreground">Loading…</p>
        );
    }

    if (generator === null) {
        return (
            <div className="mx-auto max-w-md px-4 py-16 text-center">
                <h1 className="text-lg font-semibold">No generator there</h1>
                <p className="mt-2 text-sm text-muted-foreground">
                    {shortAddress(contract)} is not an Aleatory generator, or it was published
                    moments ago and has not appeared yet.
                </p>
            </div>
        );
    }

    const isArtist = wallet !== null && wallet === generator.artist;
    const missingTzip = content ? missingTzipFields(content) : [];
    const credits = generator.collab.confirmed;
    const staleCredits = content ? authorsAreStale(content, credits) : false;

    return (
        <div className="mx-auto max-w-2xl px-4 py-8">
            <Link
                href="/manage"
                className="text-xs text-muted-foreground underline hover:text-foreground"
            >
                All your generators
            </Link>

            <header className="mt-3 flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                    <h1 className="truncate text-xl font-semibold tracking-tight">
                        {generator.name || shortAddress(generator.address)}
                    </h1>
                    <p className="mt-1 text-xs text-muted-foreground">
                        <a
                            href={tzktLink(generator.address)}
                            target="_blank"
                            rel="noreferrer"
                            className="underline hover:text-foreground"
                        >
                            {shortAddress(generator.address)}
                        </a>
                        {" · "}
                        {generator.minted} minted
                        {generator.editionSize > 0
                            ? ` of ${generator.editionSize}`
                            : ", open edition"}
                    </p>
                </div>
                <Link
                    href={`/generator/${generator.address}`}
                    className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
                >
                    View public page
                </Link>
            </header>

            {!isArtist && (
                <p className="mt-6 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                    {wallet
                        ? `This generator belongs to ${shortAddress(generator.artist)}. Connect that wallet to make changes.`
                        : "Connect the wallet that owns this generator to make changes."}
                    {!wallet && (
                        <button
                            type="button"
                            onClick={() => void connect()}
                            className="ml-2 underline hover:text-foreground"
                        >
                            Connect
                        </button>
                    )}
                </p>
            )}

            {isArtist && content && (
                <div className="mt-6 space-y-4">
                    {missingTzip.length > 0 && (
                        <Control
                            title="Metadata update available"
                            detail={`Marketplaces like objkt read ${missingTzip.join(", ")} off this generator, and it was deployed before those existed. One signature adds them; nothing else in your metadata changes.`}
                        >
                            <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                    void run("tzip", (c) =>
                                        pushContent(
                                            c,
                                            generator.address,
                                            JSON.stringify(patchTzipFields(content)),
                                        ),
                                    )
                                }
                                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60"
                            >
                                {busy === "tzip" ? "Signing…" : "Push update"}
                            </button>
                        </Control>
                    )}

                    {staleCredits && (
                        <Control
                            title="Credits out of date"
                            detail="A collaborator has accepted since this was deployed. This site reads the chain, so it already credits them; the metadata document marketplaces read does not. One signature brings it in line, and nothing else in your metadata changes."
                        >
                            <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() =>
                                    void run("credits", (c) =>
                                        pushContent(
                                            c,
                                            generator.address,
                                            JSON.stringify(patchAuthors(content, credits)),
                                        ),
                                    )
                                }
                                className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60"
                            >
                                {busy === "credits" ? "Signing…" : "Push credits"}
                            </button>
                        </Control>
                    )}

                    <TagsControl
                        initial={cleanTags(content.tags)}
                        busy={busy === "tags"}
                        disabled={busy !== null}
                        onSave={(tags) =>
                            void run("tags", (c) =>
                                pushContent(
                                    c,
                                    generator.address,
                                    JSON.stringify(patchTags(content, tags)),
                                ),
                            )
                        }
                    />
                </div>
            )}

            {note && (
                <p
                    className={`mt-6 rounded-md px-3 py-2 text-sm ${
                        note.kind === "ok"
                            ? "border border-success/40 bg-success/10"
                            : "border border-destructive/40 bg-destructive/10"
                    }`}
                >
                    {note.text}
                </p>
            )}

            <fieldset disabled={!isArtist || busy !== null} className="mt-8 space-y-4">
                <Control
                    title="Sale"
                    detail={
                        generator.soldOut
                            ? "This edition has sold out."
                            : generator.paused
                              ? "Nobody can mint while this is paused."
                              : "Open for minting."
                    }
                >
                    <button
                        type="button"
                        onClick={() =>
                            void run("pause", (c) =>
                                setPaused(c, generator.address, !generator.paused),
                            )
                        }
                        className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60"
                    >
                        {busy === "pause" ? "Signing…" : generator.paused ? "Resume" : "Pause"}
                    </button>
                </Control>

                <ValueControl
                    title="Price"
                    detail="What a collector pays, before render costs."
                    initial={formatTez(Number(generator.priceMutez))}
                    suffix="ꜩ"
                    busy={busy === "price"}
                    onSubmit={(raw) => {
                        const mutez = parseTez(raw);
                        if (mutez === null) {
                            setNote({ kind: "bad", text: "That price does not look right." });
                            return;
                        }
                        void run("price", (c) => setPrice(c, generator.address, mutez));
                    }}
                />

                <ValueControl
                    title="Edition size"
                    detail={`Currently ${
                        generator.editionSize === 0 ? "open" : generator.editionSize
                    }. It can shrink to as low as ${generator.minted} minted, and can never grow.`}
                    initial={String(generator.editionSize)}
                    busy={busy === "edition"}
                    onSubmit={(raw) => {
                        const size = Number.parseInt(raw, 10);
                        if (!Number.isFinite(size) || size < 0) {
                            setNote({
                                kind: "bad",
                                text: "That edition size does not look right.",
                            });
                            return;
                        }
                        void run("edition", (c) => setEditionSize(c, generator.address, size));
                    }}
                />

                {!generator.providerReachable && (
                    <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
                        Your render provider is not answering. A mint asks them what they charge, so
                        nobody can buy from this generator until you switch to one that does. Your
                        price and everything else are untouched.
                    </p>
                )}

                <Control
                    title="Render provider"
                    detail={`${shortAddress(generator.provider)}, ${formatTez(
                        Number(generator.renderGasMutez),
                    )} ꜩ per piece, which is what they charge today. A mint pays their price at the time. Switch at any time.`}
                >
                    <select
                        defaultValue=""
                        onChange={(e) => {
                            const next = providers.find((p) => p.address === e.target.value);
                            if (!next) return;
                            void run("provider", (c) =>
                                setProvider(
                                    c,
                                    generator.address,
                                    next.address,
                                    BigInt(next.renderGasMutez),
                                ),
                            );
                        }}
                        className="rounded-md border border-border bg-background px-3 py-1.5 text-sm"
                    >
                        <option value="">{busy === "provider" ? "Signing…" : "Switch to…"}</option>
                        {providers
                            .filter((p) => p.address !== generator.provider)
                            .map((p) => (
                                <option key={p.address} value={p.address}>
                                    {p.name || shortAddress(p.address)} —{" "}
                                    {formatTez(p.renderGasMutez)} ꜩ
                                </option>
                            ))}
                    </select>
                </Control>

                <Control
                    title="Let Aleatory publish your images"
                    detail={
                        generator.trustResolver
                            ? `On. Writers authorised by the resolver at ${shortAddress(generator.resolver)} may publish metadata for your unrevealed pieces, which is what lets a provider work without further setup.`
                            : "Off. Only your chosen provider's agent may publish metadata here."
                    }
                >
                    <button
                        type="button"
                        onClick={() =>
                            void run("trust", (c) =>
                                setTrustResolver(c, generator.address, !generator.trustResolver),
                            )
                        }
                        className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-60"
                    >
                        {busy === "trust"
                            ? "Signing…"
                            : generator.trustResolver
                              ? "Turn off"
                              : "Turn on"}
                    </button>
                </Control>
            </fieldset>

            <section className="mt-10 border-t border-border pt-6">
                <h2 className="text-sm font-medium">Permanent</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                    Set when you published. These can never be changed.
                </p>
                <dl className="mt-3 divide-y divide-border rounded-lg border border-border text-sm">
                    <Row label="Source" value={generator.codeUri} mono />
                    <Row label="Code hash" value={generator.codeHash} mono />
                    <Row
                        label="Royalty"
                        value={`${(generator.royaltyTotalBps / 100).toFixed(2)}% across ${
                            generator.royalties.length
                        } recipient${generator.royalties.length === 1 ? "" : "s"}`}
                    />
                    <Row label="Owner" value={<AccountLink address={generator.artist} />} />
                </dl>
            </section>

            <section className="mt-10 border-t border-border pt-6">
                <h2 className="text-sm font-medium">List nicely on objkt</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                    A logo, a banner and a token link live on objkt's own collection page, not in
                    anything your contract carries. Open your collection there and paste this into
                    its Token link field, so a piece viewed on objkt links back to its page here,
                    and set up an icon and a banner while you're there.
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                    Clear the Website field first: it's filled from this contract's own metadata,
                    and objkt refuses to save the page until it's empty, since a website there needs
                    a domain verified through tzprofiles.
                </p>
                <a
                    href={objktManageLink(generator.address)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-block rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent"
                >
                    Open on objkt
                </a>
                <div className="mt-3">
                    <CopyField
                        value={objktTokenLinkTemplate(generator.address)}
                        label="Token link"
                    />
                </div>
            </section>
        </div>
    );
}

function Control({
    title,
    detail,
    stack = false,
    children,
}: {
    title: string;
    detail: string;
    stack?: boolean;
    children: React.ReactNode;
}) {
    if (stack) {
        return (
            <div className="space-y-3 rounded-lg border border-border p-4">
                <div>
                    <p className="text-sm font-medium">{title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
                </div>
                <div>{children}</div>
            </div>
        );
    }
    return (
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-border p-4">
            <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    );
}

function TagsControl({
    initial,
    busy,
    disabled,
    onSave,
}: {
    initial: string[];
    busy: boolean;
    disabled: boolean;
    onSave: (tags: string[]) => void;
}) {
    const onChainKey = JSON.stringify(initial);
    const [tags, setTags] = useState<string[]>(initial);
    useEffect(() => {
        setTags(JSON.parse(onChainKey) as string[]);
    }, [onChainKey]);

    const changed = JSON.stringify(cleanTags(tags)) !== onChainKey;

    return (
        <Control
            stack
            title="Tags"
            detail="Marketplaces, search and Genuary read these from your generator's metadata. One signature updates them, and nothing else in your metadata changes. Genuary counts a piece when the genuary27 or genuary2027 tag is on it at the end of the UTC day it was sealed."
        >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                    <TagInput tags={tags} onChange={setTags} disabled={disabled} />
                </div>
                <button
                    type="button"
                    disabled={disabled || !changed}
                    onClick={() => onSave(tags)}
                    className="min-h-[42px] shrink-0 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
                >
                    {busy ? "Signing…" : "Save tags"}
                </button>
            </div>
        </Control>
    );
}

function ValueControl({
    title,
    detail,
    initial,
    suffix,
    busy,
    onSubmit,
}: {
    title: string;
    detail: string;
    initial: string;
    suffix?: string;
    busy: boolean;
    onSubmit: (raw: string) => void;
}) {
    const [value, setValue] = useState(initial);
    useEffect(() => setValue(initial), [initial]);

    return (
        <Control title={title} detail={detail}>
            <div className="flex items-center gap-2">
                <input
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    inputMode="decimal"
                    aria-label={title}
                    className="w-24 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
                />
                {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
                <button
                    type="button"
                    onClick={() => onSubmit(value)}
                    disabled={value === initial}
                    className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
                >
                    {busy ? "Signing…" : "Set"}
                </button>
            </div>
        </Control>
    );
}

function Row({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
    return (
        <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
            <dt className="shrink-0 text-muted-foreground">{label}</dt>
            <dd className={`min-w-0 truncate text-right ${mono ? "font-mono text-xs" : ""}`}>
                {value}
            </dd>
        </div>
    );
}
