import Link from "next/link";
import { GENUARY_DAYS } from "@/lib/genuary";
import { spread } from "@/lib/genuary-wall";
import type { MonthTotals } from "@/lib/genuary-wrapped";
import { ALBUM_BUTTON, ALBUM_LINK } from "./album";
import { StillWall } from "./StillWall";
import { headlineSize, SCRIM } from "./style";

const HEADLINE = "What a Genuary.";

/** The top of `/genuary` once the event is over: the month's art, what it came to, and Wrapped. */
export function GenuaryClosing({
    entries,
    totals,
}: {
    /** The event's entries, whose covers make the wall. */
    entries: readonly { readonly address: string; readonly coverUrl?: string }[];
    /** Null when they could not be read. */
    totals: MonthTotals | null;
}) {
    const wall = spread(
        entries.flatMap((e) => (e.coverUrl ? [{ key: e.address, imageUrl: e.coverUrl }] : [])),
        24,
    );
    const numbers: [number, string][] = totals
        ? [
              [GENUARY_DAYS, "day"],
              [totals.pieces, "piece"],
              [totals.artists, "artist"],
              [totals.collectors, "collector"],
          ]
        : [];
    return (
        <section
            aria-labelledby="genuary-closing-heading"
            className="mx-auto max-w-7xl px-4 pt-8 sm:pt-10"
        >
            <div className="relative flex min-h-[40rem] items-end overflow-hidden rounded-3xl border border-white/20 bg-black text-white sm:min-h-[46rem]">
                <div aria-hidden className="absolute inset-0">
                    <StillWall
                        pieces={wall}
                        aspect={0.6}
                        className="wrapped-drift h-full w-full sm:hidden"
                    />
                    <StillWall
                        pieces={wall}
                        aspect={1.7}
                        className="wrapped-drift hidden h-full w-full sm:flex"
                    />
                </div>
                <div
                    className={`relative flex w-full flex-col items-start gap-6 ${SCRIM} px-5 pb-7 pt-32 sm:px-10 sm:pb-10`}
                >
                    <h1
                        id="genuary-closing-heading"
                        style={headlineSize(HEADLINE, 4.5)}
                        className="font-bold leading-[0.98] tracking-[-0.035em]"
                    >
                        {HEADLINE}
                    </h1>
                    {numbers.length > 0 && (
                        <ul className="grid grid-cols-2 gap-x-10 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-14">
                            {numbers.map(([count, noun]) => (
                                <li key={noun} className="text-base font-semibold sm:text-xl">
                                    <span className="block text-4xl font-bold leading-none tracking-tight tabular-nums sm:text-6xl">
                                        {count.toLocaleString("en-US")}
                                    </span>{" "}
                                    {count === 1 ? noun : `${noun}s`}
                                </li>
                            ))}
                        </ul>
                    )}
                    <p className="max-w-3xl text-balance text-lg font-semibold leading-snug sm:text-2xl">
                        Artists, you made it. Collectors, you gave it a home. It&apos;s all on Tezos
                        for good. Thank you.
                    </p>
                    <div className="flex w-full flex-wrap items-center gap-x-7 gap-y-3">
                        <Link href="/genuary/wrapped" className={ALBUM_BUTTON}>
                            See my Wrapped
                        </Link>
                        <Link href="/genuary/theater" className={ALBUM_LINK}>
                            Watch in the theater
                        </Link>
                    </div>
                </div>
            </div>
        </section>
    );
}
