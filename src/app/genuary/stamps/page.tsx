import type { Metadata } from "next";
import { StampLegend } from "@/components/genuary/StampGuide";
import { StampSheet } from "@/components/genuary/StampSheet";
import { StampsNeeded } from "@/components/genuary/StampsNeeded";
import { WalletFinder } from "@/components/genuary/WalletFinder";
import { BRAND } from "@/lib/config";
import { claimsAreOpen } from "@/lib/genuary-claim-desk";
import { getCupWindowDates } from "@/lib/genuary-cup-visibility";
import { sampleStampCard, STAMPS_TO_CLAIM } from "@/lib/genuary-stamps";
import { getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const DESCRIPTION =
    "31 days, two stamps a day: one for making, one for collecting. Every stamp is drawn from the piece that earned it.";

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
    const opens = getCupWindowDates(windowStartIso).windowEndDate;
    return (
        <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:py-14">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
                <header className="space-y-4">
                    <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                        Genuary 2027
                    </p>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                        Stamp card
                    </h1>
                    <p className="text-base leading-relaxed text-foreground sm:text-lg">
                        31 days, two stamps a day: one for making, one for collecting. Every stamp
                        is drawn from the piece that earned it, so your card is yours alone.
                    </p>
                    <p className="text-base leading-relaxed text-muted-foreground">
                        {claimsAreOpen() ? (
                            <>
                                Got <StampsNeeded stamps={STAMPS_TO_CLAIM} /> stamps? Your free
                                claim is open!
                            </>
                        ) : (
                            `With ${STAMPS_TO_CLAIM} stamps or more, your card becomes a collectible. Claiming opens on ${opens} at 00:00 UTC, one click and one per wallet.`
                        )}
                    </p>
                </header>
                <WalletFinder
                    path="/genuary/stamps"
                    own={claimsAreOpen() ? "Claim my card" : "Open your card"}
                    connectLabel="Connect to see your card"
                    open="Open card"
                />
            </div>
            <section aria-labelledby="stamp-sample-heading" className="space-y-4">
                <h2
                    id="stamp-sample-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    What a full month looks like
                </h2>
                <StampSheet
                    card={sampleStampCard()}
                    today={null}
                    ended
                    windowStartIso={windowStartIso}
                    sample
                />
            </section>
            <StampLegend />
        </div>
    );
}
