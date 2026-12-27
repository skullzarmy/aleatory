import Link from "next/link";
import { spread } from "@/lib/genuary-wall";
import { StillWall } from "./StillWall";

/** The way into Wrapped from `/genuary`, once the event is over. */
export function WrappedBand({
    entries,
}: {
    /** The event's entries, whose covers make the wall. */
    entries: readonly { readonly address: string; readonly coverUrl?: string }[];
}) {
    const wall = spread(
        entries.flatMap((e) => (e.coverUrl ? [{ key: e.address, imageUrl: e.coverUrl }] : [])),
        12,
    );
    return (
        <section
            aria-labelledby="genuary-wrapped-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="grid gap-8 overflow-hidden rounded-2xl border border-white/20 bg-[#15171b] p-6 text-white sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-12">
                <div className="space-y-4">
                    <h2
                        id="genuary-wrapped-heading"
                        className="text-2xl font-semibold tracking-tight sm:text-3xl"
                    >
                        Your Genuary Wrapped is here
                    </h2>
                    <p className="text-sm leading-relaxed text-[#d5d9e2] sm:text-base">
                        See the art you made and collected, played back.
                    </p>
                    <Link
                        href="/genuary/wrapped"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#ff6b47] px-5 py-2.5 text-sm font-semibold text-[#17181c] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#15171b]"
                    >
                        See my Wrapped
                    </Link>
                </div>
                {wall.length > 0 && (
                    <div aria-hidden className="overflow-hidden rounded-xl">
                        <StillWall
                            pieces={wall}
                            aspect={2}
                            className="wrapped-drift aspect-[2/1]"
                        />
                    </div>
                )}
            </div>
        </section>
    );
}
