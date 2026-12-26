import Link from "next/link";
import { ALBUM, ALBUM_BUTTON, STAMP_GAME } from "./album";
import { ClaimLine } from "./ClaimLine";
import { OwnPageLink } from "./OwnPageLink";
import { StampTrio } from "./StampTrio";

/** The stamp card's place on `/genuary`: the game in a line, the prize, and the way in. */
export function StampCardBand({
    opens,
    ended,
    claiming = false,
}: {
    /** The UTC date claiming opens, as `February 1`. */
    opens: string;
    ended: boolean;
    /** Cards can be claimed right now. */
    claiming?: boolean;
}) {
    return (
        <section
            aria-labelledby="genuary-stamps-heading"
            className="mx-auto max-w-7xl px-4 pt-12 sm:pt-14"
        >
            <div
                className={`grid gap-6 overflow-hidden rounded-2xl bg-[radial-gradient(40rem_30rem_at_50%_0%,#7a2c1a,transparent)] p-6 sm:p-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-12 lg:bg-[radial-gradient(44rem_34rem_at_80%_50%,#7a2c1a,transparent)] ${ALBUM}`}
            >
                <div className="space-y-5 lg:order-first">
                    <h2
                        id="genuary-stamps-heading"
                        className="text-balance text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl"
                    >
                        {claiming
                            ? "Your stamp card is ready"
                            : ended
                              ? "Your card is almost ready"
                              : "Collect stamps all month"}
                    </h2>
                    {!ended && <p className="text-pretty text-lg sm:text-xl">{STAMP_GAME}</p>}
                    <p className="text-pretty text-lg font-bold text-[#ffd9a0] sm:text-xl">
                        <ClaimLine opens={opens} ended={ended} claiming={claiming} />
                    </p>
                    {ended ? (
                        <Link href="/genuary/stamps" className={ALBUM_BUTTON}>
                            {claiming ? "Claim my card" : "See my card"}
                        </Link>
                    ) : (
                        <OwnPageLink
                            path="/genuary/stamps"
                            own="See my card"
                            start="Start my card"
                            button
                        />
                    )}
                </div>
                <div className="order-first mx-auto w-full max-w-sm lg:order-last lg:max-w-none">
                    <StampTrio />
                </div>
            </div>
        </section>
    );
}
