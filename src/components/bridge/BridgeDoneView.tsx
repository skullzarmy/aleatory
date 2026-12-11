"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Share2 } from "lucide-react";
import { BRAND } from "@/lib/config";
import { BRIDGE_DONE, BRIDGE_HELP } from "@/lib/bridge-content";
import {
    loadBridgeProgress,
    updateBridgeProgress,
    type BridgePublishedPiece,
} from "@/lib/bridge-progress";
import { getBridgeSketch } from "@/lib/bridge-sketches";
import { detectParams } from "@/lib/detect";
import { getDraft, saveDraft, type Draft } from "@/lib/draft";
import { Frame } from "@/components/studio/Frame";
import { useDeps } from "@/components/useDeps";
import { ipfsImageUrl } from "@/utils/ipfs";

export function BridgeDoneView() {
    const router = useRouter();
    const [published, setPublished] = useState<BridgePublishedPiece | null>(null);
    const [savedDraft, setSavedDraft] = useState<Draft | null>(null);
    const [pieceDraftId, setPieceDraftId] = useState<string | null>(null);
    const [hydrated, setHydrated] = useState(false);
    const [copied, setCopied] = useState(false);
    const [statusMsg, setStatusMsg] = useState("");
    const [isJanuary, setIsJanuary] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const progress = loadBridgeProgress();
        if (progress.published) setPublished(progress.published);
        if (progress.pieceDraftId) setPieceDraftId(progress.pieceDraftId);
        setIsJanuary(new Date().getUTCMonth() === 0);

        async function loadSavedDraft() {
            if (progress.pieceDraftId) {
                try {
                    const draft = await getDraft(progress.pieceDraftId);
                    if (draft && !cancelled) setSavedDraft(draft);
                } catch {
                    // IndexedDB unavailable.
                }
            }
            if (!cancelled) setHydrated(true);
        }

        void loadSavedDraft();
        return () => {
            cancelled = true;
        };
    }, []);

    const draftHtml = savedDraft?.html ?? "";
    const { deps, ready: depsReady } = useDeps(draftHtml);
    const params = useMemo(() => detectParams(draftHtml)?.params ?? [], [draftHtml]);

    const pieceTitle = published?.title || savedDraft?.name || "Your generative piece";
    const pieceHref = published?.address ? `/generator/${published.address}` : "/manage";
    const liveSeed = published?.seed || savedDraft?.seed || "bridge-piece";

    async function handleOpenStudio() {
        if (pieceDraftId) {
            router.push(`/studio/${pieceDraftId}/publish?from=bridge`);
            return;
        }
        const pair = getBridgeSketch(5);
        const draftId = `bridge-piece-${Date.now()}`;
        const fresh: Draft = {
            id: draftId,
            name: "My first piece",
            kindId: 0,
            html: pair.start,
            seed: pair.referenceSeed,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            source: "bridge",
        };
        try {
            await saveDraft(fresh);
            updateBridgeProgress((cur) => ({ ...cur, pieceDraftId: draftId }));
        } catch {
            // Proceed even if storage write failed.
        }
        router.push(`/studio/${draftId}/publish?from=bridge`);
    }

    async function handleShare() {
        const pieceUrl = `${BRAND.url.replace(/\/$/, "")}${pieceHref}`;
        const text = `${BRIDGE_DONE.shareLine} ${pieceUrl}`;
        try {
            if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
                await navigator.share({
                    title: pieceTitle,
                    text: BRIDGE_DONE.shareLine,
                    url: pieceUrl,
                });
                setStatusMsg("Shared.");
                return;
            }
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setStatusMsg("Copied.");
            window.setTimeout(() => setCopied(false), 2200);
        } catch {
            // User dismissed native share dialog or clipboard unavailable.
        }
    }

    const previewNode = published?.coverUri ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={ipfsImageUrl(published.coverUri)}
            alt={pieceTitle}
            width={600}
            height={600}
            className="aspect-square w-full object-cover"
        />
    ) : savedDraft ? (
        <div className="relative aspect-square w-full bg-card-background">
            {depsReady ? (
                <Frame
                    html={savedDraft.html}
                    seed={liveSeed}
                    params={params}
                    deps={deps}
                    title={pieceTitle}
                />
            ) : (
                <p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
                    Loading preview…
                </p>
            )}
            <span className="sr-only">{pieceTitle}</span>
        </div>
    ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src="/bridge/ref/span-8.png"
            alt={pieceTitle}
            width={600}
            height={600}
            className="aspect-square w-full object-cover"
        />
    );

    return (
        <div className="mx-auto max-w-5xl px-4 py-10 sm:py-16">
            <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
                {statusMsg}
            </div>

            <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:items-center">
                {/* Preview: stacked on compact, beside text from medium up */}
                <div className="md:col-span-5">
                    <div className="overflow-hidden rounded-xl border border-border bg-card-background shadow-sm">
                        {previewNode}
                    </div>
                </div>

                {/* Copy & actions */}
                <div className="space-y-6 md:col-span-7">
                    {!hydrated || published ? (
                        <>
                            <header className="space-y-3">
                                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                    The Bridge
                                </p>
                                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                                    {BRIDGE_DONE.title}
                                </h1>
                                {published?.title && (
                                    <p className="text-base font-semibold text-foreground">
                                        {published.title}
                                    </p>
                                )}
                                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                                    {BRIDGE_DONE.body}
                                </p>
                            </header>

                            <div className="flex flex-wrap gap-3">
                                <Link
                                    href={pieceHref}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                                >
                                    <span>{BRIDGE_DONE.buttons.view}</span>
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </Link>

                                <button
                                    type="button"
                                    onClick={() => void handleShare()}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-accent coarse-touch-target"
                                >
                                    {copied ? (
                                        <Check
                                            className="h-4 w-4 text-success"
                                            aria-hidden="true"
                                        />
                                    ) : (
                                        <Share2 className="h-4 w-4" aria-hidden="true" />
                                    )}
                                    <span>{copied ? "Copied" : BRIDGE_DONE.buttons.share}</span>
                                </button>

                                {isJanuary && (
                                    <Link
                                        href="/genuary"
                                        className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-accent coarse-touch-target"
                                    >
                                        {BRIDGE_DONE.buttons.genuary}
                                    </Link>
                                )}

                                <Link
                                    href="/studio/new"
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card-background px-4 py-2.5 text-sm font-medium text-foreground hover:bg-accent coarse-touch-target"
                                >
                                    {BRIDGE_DONE.buttons.another}
                                </Link>
                            </div>
                        </>
                    ) : (
                        <>
                            <header className="space-y-3">
                                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                    The Bridge
                                </p>
                                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                                    {BRIDGE_DONE.notPublished.title}
                                </h1>
                                <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                                    {BRIDGE_DONE.notPublished.body}
                                </p>
                            </header>

                            <div className="flex flex-wrap gap-3">
                                <button
                                    type="button"
                                    onClick={() => void handleOpenStudio()}
                                    className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-alea-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-alea-700 coarse-touch-target"
                                >
                                    <span>{BRIDGE_DONE.notPublished.button}</span>
                                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>
                        </>
                    )}

                    <div className="space-y-3 border-t border-border pt-6 text-sm leading-relaxed text-muted-foreground">
                        <p>
                            Want to keep going? The full{" "}
                            <Link
                                href="/studio"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                Studio
                            </Link>{" "}
                            and{" "}
                            <Link
                                href="/templates"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                starter templates
                            </Link>{" "}
                            are open to you, and our{" "}
                            <a
                                href={BRAND.discord}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                Discord
                            </a>{" "}
                            is where artists share what they&apos;re making.
                        </p>

                        <p className="text-xs">
                            {BRIDGE_HELP.prompt}{" "}
                            <a
                                href={BRIDGE_HELP.href}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-alea-600 dark:hover:text-alea-300"
                            >
                                {BRIDGE_HELP.linkLabel}
                            </a>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
