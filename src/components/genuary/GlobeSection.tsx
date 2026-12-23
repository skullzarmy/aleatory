import { Fragment } from "react";
import { ArrowUpRight } from "lucide-react";
import { GENUARY } from "@/lib/genuary";

const INLINE_LINK_CLASS =
    "rounded font-semibold text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const PRIMARY_CTA_CLASS =
    "inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-genuary px-5 py-2.5 text-sm font-semibold text-genuary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

const KBD_CLASS =
    "rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground";

function renderWithKeys(text: string) {
    return text.split(/(\[[^\]]+\])/g).map((part, idx) => {
        if (part.startsWith("[") && part.endsWith("]")) {
            return (
                <kbd key={`${idx}-${part}`} className={KBD_CLASS}>
                    {part.slice(1, -1)}
                </kbd>
            );
        }
        return <Fragment key={idx}>{part}</Fragment>;
    });
}

export function GlobeSection() {
    const { globe } = GENUARY;

    return (
        <section
            id="globe"
            aria-labelledby="genuary-globe-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="overflow-hidden rounded-2xl border border-genuary/30 bg-genuary-soft">
                <div className="grid grid-cols-1 lg:grid-cols-12 lg:items-center">
                    <div className="order-2 p-6 sm:p-10 lg:order-1 lg:col-span-5">
                        <h2
                            id="genuary-globe-heading"
                            className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
                        >
                            {globe.heading}
                        </h2>

                        <p className="mt-4 text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            {globe.bodyPrefix}{" "}
                            <a
                                href={globe.yoeshiLabs.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={INLINE_LINK_CLASS}
                            >
                                {globe.yoeshiLabs.label}
                            </a>
                            {globe.bodySuffix}
                        </p>

                        <ul className="mt-5 space-y-3 text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            {globe.places.map((place) => (
                                <li key={place.name}>
                                    <span className="block font-semibold text-foreground">
                                        {place.name}
                                    </span>
                                    <span>{place.description}</span>
                                </li>
                            ))}
                        </ul>

                        <div className="mt-6">
                            <a
                                href={globe.cta.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={PRIMARY_CTA_CLASS}
                            >
                                {globe.cta.label}
                                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                            </a>
                        </div>
                    </div>

                    <div className="order-1 p-6 pb-0 sm:p-10 sm:pb-0 lg:order-2 lg:col-span-7 lg:self-center lg:pb-10 lg:pl-0">
                        <figure>
                            <video
                                controls
                                playsInline
                                preload="none"
                                width={globe.video.width}
                                height={globe.video.height}
                                poster={globe.video.poster}
                                aria-label={globe.video.ariaLabel}
                                className="block aspect-video w-full rounded-xl border border-genuary/30 bg-black"
                            >
                                <source src={globe.video.src} type="video/mp4" />
                                <track
                                    src={globe.video.captionsSrc}
                                    kind="captions"
                                    srcLang={globe.video.captionsLang}
                                    label={globe.video.captionsLabel}
                                    default
                                />
                            </video>
                            <figcaption className="mt-3 text-sm text-genuary-soft-foreground">
                                {globe.video.caption}
                            </figcaption>
                        </figure>
                    </div>
                </div>

                <div className="grid grid-cols-1 divide-y divide-genuary/30 border-t border-genuary/30 md:grid-cols-2 md:divide-x md:divide-y-0">
                    <div className="p-6 sm:p-10">
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-genuary-soft-foreground">
                            {globe.talks.heading}
                        </h3>

                        <ul className="mt-4 flex flex-wrap gap-2">
                            {globe.talks.days.map((day) => (
                                <li
                                    key={day}
                                    className="rounded-md border border-genuary/45 bg-background/85 px-3 py-1.5 font-mono text-sm font-semibold text-foreground"
                                >
                                    {day}
                                </li>
                            ))}
                        </ul>

                        <p className="mt-4 text-sm leading-relaxed text-genuary-soft-foreground sm:text-base">
                            {globe.talks.linePrefix}{" "}
                            <a
                                href={globe.talks.yoeshi.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={INLINE_LINK_CLASS}
                            >
                                {globe.talks.yoeshi.label}
                            </a>{" "}
                            {globe.talks.lineMiddle}{" "}
                            <a
                                href={globe.talks.aleatory.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={INLINE_LINK_CLASS}
                            >
                                {globe.talks.aleatory.label}
                            </a>{" "}
                            {globe.talks.lineSuffix}
                        </p>
                    </div>

                    <div className="p-6 sm:p-10">
                        <h3 className="text-sm font-semibold uppercase tracking-wider text-genuary-soft-foreground">
                            {globe.firstTime.heading}
                        </h3>

                        <ul className="mt-4 list-disc space-y-2.5 pl-5 text-sm leading-relaxed text-genuary-soft-foreground marker:text-genuary/70 sm:text-base">
                            {globe.firstTime.items.map((item) => (
                                <li key={item}>{renderWithKeys(item)}</li>
                            ))}
                        </ul>
                    </div>
                </div>
            </div>
        </section>
    );
}
