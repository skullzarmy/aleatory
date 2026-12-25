import type { Metadata } from "next";
import { ClaimLine } from "@/components/genuary/ClaimLine";
import { StampLegend } from "@/components/genuary/StampGuide";
import { StampSheet } from "@/components/genuary/StampSheet";
import { WalletFinder } from "@/components/genuary/WalletFinder";
import { BRAND } from "@/lib/config";
import { getGenuaryClockState } from "@/lib/genuary";
import { claimsAreOpen } from "@/lib/genuary-claim-desk";
import { getCupWindowDates } from "@/lib/genuary-cup-visibility";
import { sampleStampCard } from "@/lib/genuary-stamps";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const DESCRIPTION = "Make art. Collect art. Fill your card. 31 days of Genuary, two stamps a day.";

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
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
                <header className="space-y-4">
                    <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                        Genuary 2027
                    </p>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                        Fill your stamp card
                    </h1>
                    <p className="text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg">
                        Make something, get a stamp. Collect something, get another. Every stamp is
                        drawn from the art behind it, so no two cards look alike.
                    </p>
                    <p className="text-pretty text-base font-semibold leading-relaxed text-foreground sm:text-lg">
                        <ClaimLine opens={opens} ended={ended} claiming={claiming} />
                    </p>
                </header>
                <WalletFinder
                    path="/genuary/stamps"
                    own={claiming ? "Claim my card" : "Open my card"}
                    connectLabel="Connect to see my card"
                    open="Open card"
                />
            </div>
            <section aria-labelledby="stamp-sample-heading" className="space-y-4">
                <h2
                    id="stamp-sample-heading"
                    className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                >
                    Here&apos;s a full card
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
