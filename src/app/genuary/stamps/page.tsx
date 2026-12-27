import type { Metadata } from "next";
import { ALBUM, STAMP_GAME } from "@/components/genuary/album";
import { ClaimLine } from "@/components/genuary/ClaimLine";
import { ClaimOrSee } from "@/components/genuary/ClaimOrSee";
import { StampSheet } from "@/components/genuary/StampSheet";
import { StampTrio } from "@/components/genuary/StampTrio";
import { WalletFinder } from "@/components/genuary/WalletFinder";
import { BRAND } from "@/lib/config";
import { getGenuaryClockState } from "@/lib/genuary";
import { claimsAreOpen } from "@/lib/genuary-claim-desk";
import { getCupWindowDates } from "@/lib/genuary-cup-visibility";
import { sampleStampCard } from "@/lib/genuary-stamps";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const DESCRIPTION = STAMP_GAME;

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/stamps" },
    title: "Stamp card · Genuary 2027",
    description: DESCRIPTION,
    openGraph: {
        type: "website",
        title: "Stamp card · Genuary 2027",
        description: DESCRIPTION,
        url: `${BRAND.url}/genuary/stamps`,
    },
};

export default function GenuaryStampsPage() {
    const windowStartIso = getGenuaryWindowStartIso();
    const opens = getCupWindowDates(windowStartIso).windowEndDay;
    const ended = getGenuaryClockState(getGenuaryNow().getTime(), windowStartIso).phase === "after";
    const claiming = claimsAreOpen();
    return (
        <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:py-14">
            <div className="grid gap-8 lg:grid-cols-2 lg:items-center lg:gap-14">
                <div className="min-w-0 space-y-6">
                    <header className="space-y-5">
                        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                            Genuary 2027
                        </p>
                        <h1 className="text-balance text-4xl font-bold tracking-tight text-foreground sm:text-6xl">
                            {claiming
                                ? "See your stamp card"
                                : ended
                                  ? "Your card is almost ready"
                                  : "Fill your stamp card"}
                        </h1>
                        {!ended && (
                            <p className="text-pretty text-lg text-foreground sm:text-xl">
                                {STAMP_GAME}
                            </p>
                        )}
                        <p className="text-pretty text-lg font-bold text-genuary sm:text-xl">
                            <ClaimLine opens={opens} ended={ended} claiming={claiming} />
                        </p>
                    </header>
                    <WalletFinder
                        path="/genuary/stamps"
                        own={claiming ? <ClaimOrSee /> : "See my card"}
                        connectLabel={ended ? "Connect to see my card" : "Start my card"}
                        open="Open card"
                    />
                </div>
                <div
                    className={`order-first rounded-2xl bg-[radial-gradient(30rem_24rem_at_60%_50%,#7a2c1a,transparent)] px-4 lg:order-last ${ALBUM}`}
                >
                    <StampTrio />
                </div>
            </div>
            <section aria-labelledby="stamp-sample-heading" className="space-y-4">
                <h2
                    id="stamp-sample-heading"
                    className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
                >
                    {ended ? "Here's a full card" : "Yours could look like this"}
                </h2>
                <StampSheet card={sampleStampCard()} today={null} ended sample />
            </section>
        </div>
    );
}
