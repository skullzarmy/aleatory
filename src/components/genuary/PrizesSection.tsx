import type { ReactNode } from "react";
import Link from "next/link";
import { GENUARY, type GenuaryPrizeTier } from "@/lib/genuary";
import { ALBUM, ALBUM_BUTTON } from "./album";
import { GOLD } from "./CupStakes";

/** Sizes follow the money, so the rows read from the biggest prize down. */
const ROW_SIZE: Record<GenuaryPrizeTier["id"], string> = {
    grand: "text-[1.875rem] @md:text-[3.25rem]",
    weekly: "text-[1.625rem] @md:text-[2.625rem]",
    daily: "text-[1.375rem] @md:text-[2rem]",
};
const LINK =
    "whitespace-nowrap font-medium text-foreground underline decoration-genuary/60 underline-offset-4 hover:text-genuary";

/** What there is to win until the event ends, artists first and the Collector's Cup beside them. */
export function PrizesSection({
    today = null,
    cup = null,
}: {
    /** The live event day, when there is a piece to make today. */
    today?: number | null;
    /** The collectors' half. The artists' half takes the full width without it. */
    cup?: ReactNode;
}) {
    const { prizes, links, rules, showRules } = GENUARY;
    return (
        <section
            id="prizes"
            aria-labelledby="genuary-prizes-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <h2
                id="genuary-prizes-heading"
                className="text-3xl font-bold leading-tight tracking-tight text-foreground sm:text-[2.75rem]"
            >
                {cup ? prizes.totalPool : prizes.creatorPool}
                <span className="xtz">&nbsp;XTZ</span> in prizes
            </h2>

            <div
                className={`mt-6 grid overflow-hidden rounded-2xl bg-[radial-gradient(52rem_34rem_at_8%_0%,#7a2c1a,transparent)] sm:mt-7 ${ALBUM} ${cup ? "lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]" : ""}`}
            >
                <div className="flex flex-col px-5 py-8 sm:p-10 xl:px-[3.25rem] xl:py-12">
                    <div className="@container">
                        <h3>
                            <PrizeLabel>For artists</PrizeLabel>{" "}
                            <span
                                className={`mt-2 block pb-2 text-[min(8.5rem,21cqw)] font-bold leading-[0.95] tracking-[-0.04em] ${GOLD}`}
                            >
                                {prizes.creatorPool}
                                <span className="xtz">&nbsp;XTZ</span>
                            </span>
                        </h3>
                        <ul className="mt-5">
                            {prizes.tiers.map((tier) => (
                                <li
                                    key={tier.id}
                                    className="grid items-center gap-x-4 gap-y-1 border-t border-white/15 py-5 @[17rem]:grid-cols-[8.75rem_minmax(0,1fr)] @md:grid-cols-[15rem_minmax(0,1fr)] @xl:grid-cols-[17rem_minmax(0,1fr)] @xl:gap-x-7"
                                >
                                    <p
                                        className={`whitespace-nowrap font-bold leading-none tracking-tight ${ROW_SIZE[tier.id]}`}
                                    >
                                        {tier.amount}
                                        <span className="xtz">&nbsp;XTZ</span>
                                    </p>
                                    <div>
                                        <h4 className="text-lg font-bold leading-tight @md:text-xl">
                                            {tier.label}
                                        </h4>
                                        <p className="mt-1 text-balance text-base leading-snug text-[#d5d9e2]">
                                            {tier.summary}
                                        </p>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="mt-auto pt-4">
                        {today !== null ? (
                            <Link
                                href={`/studio/new?genuary=${String(today).padStart(2, "0")}`}
                                className={ALBUM_BUTTON}
                            >
                                Make today&apos;s piece
                            </Link>
                        ) : (
                            <a href="#how-to-enter" className={ALBUM_BUTTON}>
                                How to enter
                            </a>
                        )}
                    </div>
                </div>
                {cup}
            </div>

            <p className="mt-4 text-sm leading-7 text-muted-foreground">
                {cup ? "Weekly, grand prize and Cup" : "Weekly and grand prize"} winners also earn a
                permanent badge. Artist prizes from{" "}
                <a
                    href={links.artOnTezos.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={LINK}
                >
                    {links.artOnTezos.name}
                </a>
                {cup && (
                    <>
                        , the Cup from{" "}
                        <a
                            href="https://fafolab.xyz"
                            target="_blank"
                            rel="noopener noreferrer"
                            className={LINK}
                        >
                            FAFOlab
                        </a>
                    </>
                )}
                .{" "}
                {showRules && (
                    <Link href={rules.href} className={LINK}>
                        Official rules
                    </Link>
                )}
                {showRules && cup && <span aria-hidden="true"> · </span>}
                {cup && (
                    <Link href="/genuary/cup/rules" className={LINK}>
                        Cup rules
                    </Link>
                )}
            </p>
        </section>
    );
}

export function PrizeLabel({ children }: { children: ReactNode }) {
    return (
        <span className="block font-mono text-sm font-semibold uppercase tracking-wider text-[#ffb7a4]">
            {children}
        </span>
    );
}
