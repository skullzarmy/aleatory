"use client";

import { useState } from "react";
import { ArtifactFrame } from "@/components/piece/ArtifactFrame";
import { MintPanel } from "./MintPanel";
import type { Generator } from "@/lib/generator";
import type { OpenEntry } from "@/lib/genuary-cup-visibility";
import { randomValues, type ParamsSchema } from "@/lib/params";
import { randomPreviewSeed } from "@/lib/preview-seed";
import { maxDprFor } from "@/lib/renderLimits";
import { ShareButtons, type ArtistHandles } from "@/components/ShareButtons";
import { AcceptCredit } from "./AcceptCredit";

/**
 * The preview and the mint form, which share state: Randomize changes what is
 * drawn, so this owns the values and the preview seed and hands both down.
 * The preview opens on the cover, and Randomize or a parameter starts it
 * running, since either is a request to see a draw.
 *
 * That seed is a stand-in, and the panel says so. A collector's real seed is
 * the hash of an operation they have not sent, so the preview shows the space
 * they are buying into and not the draw they will get.
 */
export function MintView({
    generator,
    schema,
    coverUrl,
    shareUrl,
    shareText,
    shareHashtags,
    artistHandles,
    openEntry,
}: {
    generator: Generator;
    schema?: ParamsSchema | null;
    /** The artist's cover, or the newest rendered piece. */
    coverUrl?: string;
    shareUrl: string;
    shareText: string;
    shareHashtags?: readonly string[];
    artistHandles?: ArtistHandles[];
    /** Set while this generator is a Genuary entry whose mints count. */
    openEntry?: OpenEntry | null;
}) {
    // Starts on the generator's own address, so every visitor sees the same
    // first draw and the page is stable rather than reshuffling on load.
    const [previewSeed, setPreviewSeed] = useState(generator.address);
    const [values, setValues] = useState<Record<string, unknown>>({});
    const [running, setRunning] = useState(false);

    const randomize = () => {
        const next = schema?.params.length ? randomValues(schema.params) : {};
        setValues(next);
        setPreviewSeed(randomPreviewSeed());
        setRunning(true);
    };

    const hasEditorial = Boolean(
        generator.description || (generator.tags && generator.tags.length > 0),
    );

    return (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
            <div className="min-w-0 order-1 lg:col-start-1 lg:row-start-1">
                <ArtifactFrame
                    code={generator.code}
                    seed={previewSeed}
                    params={values}
                    imageUrl={coverUrl}
                    name="Generator preview"
                    maxDpr={maxDprFor(generator.address)}
                    running={running}
                    onRunningChange={setRunning}
                    onRandomize={randomize}
                />
                {running && (
                    <p className="mt-2 text-xs text-muted-foreground">
                        One draw from this generator. Yours will be different, and nobody knows how
                        until you sign.
                    </p>
                )}
            </div>

            <div className="min-w-0 order-2 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-6 space-y-4">
                <AcceptCredit generator={generator.address} collab={generator.collab} />
                <MintPanel
                    generator={generator}
                    schema={schema}
                    values={values}
                    openEntry={openEntry}
                    onValuesChange={setValues}
                    onPreview={(next, seed) => {
                        setValues(next);
                        setRunning(true);
                        // An empty seed means only the parameters moved, so the
                        // draw stays put and the change is attributable.
                        if (seed) setPreviewSeed(seed);
                    }}
                />
            </div>

            <div className="min-w-0 order-3 lg:col-start-1 lg:row-start-2 space-y-6 pt-2 lg:pt-0">
                {generator.description && (
                    <p className="whitespace-pre-line break-words text-sm leading-relaxed text-muted-foreground max-w-prose">
                        {generator.description}
                    </p>
                )}
                {generator.tags && generator.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {generator.tags.map((tag) => (
                            <span
                                key={tag}
                                className="rounded bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground"
                            >
                                {tag}
                            </span>
                        ))}
                    </div>
                )}
                <div className={`max-w-prose ${hasEditorial ? "border-t border-border pt-4" : ""}`}>
                    <ShareButtons
                        url={shareUrl}
                        text={shareText}
                        hashtags={shareHashtags}
                        artistHandles={artistHandles}
                    />
                </div>
            </div>
        </div>
    );
}
