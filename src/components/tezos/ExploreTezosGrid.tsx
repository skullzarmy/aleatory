import { ArrowUpRight } from "lucide-react";
import { Tzct } from "@/components/icons/Tzct";
import { ART_PALETTE_ALEA_CSS, hashSeed, renderGenerativeSvg } from "@/lib/genuary-art";
import { TEZOS_EXPLORE_ITEMS, TEZOS_GUIDE, TEZOS_WALLETS } from "@/lib/tezos";

/**
 * Data-driven directory of the wider Tezos art ecosystem.
 * Adding a card requires only adding an entry in `TEZOS_EXPLORE_ITEMS`.
 */
export function ExploreTezosGrid() {
    return (
        <section
            id="explore-tezos"
            aria-labelledby="tezos-explore-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="max-w-2xl">
                <h2
                    id="tezos-explore-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    {TEZOS_GUIDE.explore.heading}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    {TEZOS_GUIDE.explore.subheading}
                </p>
            </div>

            <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {TEZOS_EXPLORE_ITEMS.map((item, idx) => {
                    const swatchSvg =
                        item.icon === "tzct"
                            ? null
                            : renderGenerativeSvg(hashSeed(`tezos-explore-${item.id}`), {
                                  size: 48,
                                  family: idx % 6,
                                  strokeScale: 0.9,
                                  palette: ART_PALETTE_ALEA_CSS,
                              });

                    return (
                        <li key={item.id}>
                            <a
                                href={item.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`group flex h-full flex-col justify-between rounded-xl border p-5 transition-colors ${
                                    item.featured
                                        ? "border-alea-600 bg-card-background hover:bg-alea-100/40 dark:hover:bg-alea-900/25"
                                        : "border-border bg-card-background hover:border-alea-600/70"
                                }`}
                            >
                                <div>
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            {item.icon === "tzct" ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground"
                                                >
                                                    <Tzct size={22} />
                                                </span>
                                            ) : (
                                                <span
                                                    aria-hidden="true"
                                                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background"
                                                    // Deterministic SVG generated from static item id.
                                                    dangerouslySetInnerHTML={{
                                                        __html: swatchSvg ?? "",
                                                    }}
                                                />
                                            )}
                                            <div>
                                                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-alea-700 dark:text-alea-300">
                                                    {item.group}
                                                </p>
                                                <h3 className="text-base font-semibold text-foreground group-hover:text-alea-700 dark:group-hover:text-alea-300">
                                                    {item.name}
                                                </h3>
                                            </div>
                                        </div>
                                        <ArrowUpRight
                                            className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-alea-700 dark:group-hover:text-alea-300"
                                            aria-hidden="true"
                                        />
                                    </div>

                                    <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                                        {item.hook}
                                    </p>
                                </div>

                                <p className="mt-4 font-mono text-xs text-muted-foreground">
                                    {item.domain}
                                </p>
                            </a>
                        </li>
                    );
                })}
            </ul>

            {/* Compact wallets row */}
            <div className="mt-6 flex flex-col gap-3 rounded-xl border border-border bg-card-background px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {TEZOS_GUIDE.explore.walletsLabel}
                </span>
                <ul className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    {TEZOS_WALLETS.map((w) => (
                        <li key={w.id} className="inline-flex items-baseline gap-2">
                            <span className="font-semibold text-foreground">{w.name}</span>
                            <span className="text-xs text-muted-foreground">{w.kind}</span>
                            <a
                                href={w.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 font-mono text-xs font-medium text-alea-700 underline underline-offset-4 hover:opacity-80 dark:text-alea-300"
                            >
                                {w.domain}
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
