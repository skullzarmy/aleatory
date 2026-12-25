import Link from "next/link";
import { sampleStampCard, STAMPS_TO_CLAIM } from "@/lib/genuary-stamps";
import { StampArt } from "./StampArt";
import { StampsNeeded } from "./StampsNeeded";

/** Days of the sample card with a gold, a sealed and a plain stamp among them. */
const SHOWN = [2, 3, 7, 12, 19];

/** The stamp card's place on `/genuary`: what it is, what it becomes, and the way in. */
export function StampCardBand({
    opens,
    ended,
    claiming = false,
}: {
    /** The UTC date claiming opens, as `February 1, 2027`. */
    opens: string;
    ended: boolean;
    /** Cards can be claimed right now. */
    claiming?: boolean;
}) {
    const days = sampleStampCard().days.filter((d) => SHOWN.includes(d.day));
    return (
        <section
            aria-labelledby="genuary-stamps-heading"
            className="mx-auto max-w-7xl px-4 pt-16 sm:pt-20"
        >
            <div className="grid gap-8 overflow-hidden rounded-2xl border border-white/20 bg-[#15171b] p-6 text-white sm:p-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center lg:gap-12">
                <div className="space-y-4">
                    <h2
                        id="genuary-stamps-heading"
                        className="text-2xl font-semibold tracking-tight sm:text-3xl"
                    >
                        {claiming
                            ? "Your stamp card is ready"
                            : ended
                              ? "Your month in stamps"
                              : "Fill your stamp card"}
                    </h2>
                    <p className="text-sm leading-relaxed text-[#d5d9e2] sm:text-base">
                        {claiming ? (
                            <>
                                Got <StampsNeeded stamps={STAMPS_TO_CLAIM} /> stamps? Your free
                                claim is open!
                            </>
                        ) : ended ? (
                            `January's stamps are all in place. A card with ${STAMPS_TO_CLAIM} stamps or more becomes a collectible, claimed on the card's own page.`
                        ) : (
                            `Two stamps a day: one for making, one for collecting. Past days stay open all month, and collecting on the day itself turns the stamp gold. With ${STAMPS_TO_CLAIM} stamps or more, your card becomes a collectible you can claim from ${opens}.`
                        )}
                    </p>
                    <Link
                        href="/genuary/stamps"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-md bg-[#ff6b47] px-5 py-2.5 text-sm font-semibold text-[#17181c] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#15171b]"
                    >
                        {claiming ? "Claim my card" : "See your card"}
                    </Link>
                </div>
                <div aria-hidden className="flex items-center justify-center pb-2 pr-2">
                    {days.map(({ day, made, collected }, i) => (
                        <div
                            key={day}
                            className={`relative w-1/3 shrink-0 sm:w-1/4 ${i > 0 ? "-ml-[9%]" : ""} ${i > 2 ? "hidden sm:block" : ""}`}
                            style={{ translate: `0 ${i % 2 ? 10 : -10}%` }}
                        >
                            {collected && (
                                <StampArt
                                    kind="collected"
                                    day={day}
                                    seed={collected.seed}
                                    gold={collected.gold}
                                    tilt={7}
                                />
                            )}
                            {made && (
                                <StampArt
                                    kind="made"
                                    day={day}
                                    seed={made.seed}
                                    tilt={14}
                                    className="absolute -bottom-[5%] -right-[5%] w-[52%]"
                                />
                            )}
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
}
