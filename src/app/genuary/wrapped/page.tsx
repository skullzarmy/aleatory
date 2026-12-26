import type { Metadata } from "next";
import Link from "next/link";
import { WalletFinder } from "@/components/genuary/WalletFinder";
import { BRAND } from "@/lib/config";
import { getGenuaryClockState } from "@/lib/genuary";
import { getCupWindowDates, isWrappedOpen } from "@/lib/genuary-cup-visibility";
import { sampleStampCard } from "@/lib/genuary-stamps";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";
import { stampPile } from "@/lib/genuary-wrapped";

export const dynamic = "force-dynamic";

const DESCRIPTION = "Your whole Genuary in one picture, ready to share.";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/wrapped" },
    title: "Wrapped · Genuary 2027",
    description: DESCRIPTION,
    openGraph: {
        type: "website",
        title: "Wrapped · Genuary 2027",
        description: DESCRIPTION,
        url: `${BRAND.url}/genuary/wrapped`,
    },
};

export default function GenuaryWrappedPage() {
    const open = isWrappedOpen();
    const windowStartIso = getGenuaryWindowStartIso();
    const opens = getCupWindowDates(windowStartIso).windowEndDate;
    const live = getGenuaryClockState(getGenuaryNow().getTime(), windowStartIso).phase === "live";
    return (
        <div className="mx-auto max-w-6xl space-y-12 px-4 py-10 sm:py-14">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
                <header className="space-y-4">
                    <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                        Genuary 2027
                    </p>
                    <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                        Genuary Wrapped
                    </h1>
                    <p className="text-base leading-relaxed text-foreground sm:text-lg">
                        Your streaks. Your favorite artist. Your Collector&apos;s Cup finish. Your
                        whole January, in one picture made to share.
                    </p>
                </header>
                {open ? (
                    <WalletFinder
                        path="/genuary/wrapped"
                        own="See my Wrapped"
                        connectLabel="Connect to see my Wrapped"
                        open="Open"
                    />
                ) : (
                    <div className="space-y-2 rounded-2xl border border-border bg-card-background p-5 sm:p-6">
                        <p className="text-lg font-semibold tracking-tight text-foreground">
                            Yours drops {opens} at 00:00 UTC
                        </p>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                            Everything you make and collect {live ? "this month" : "in January"}{" "}
                            goes in it. Follow along on your{" "}
                            <Link
                                href="/genuary/stamps"
                                className="font-semibold text-foreground underline underline-offset-4 hover:text-genuary"
                            >
                                stamp card
                            </Link>
                            .
                        </p>
                    </div>
                )}
            </div>
            <div
                aria-hidden
                className="overflow-hidden rounded-3xl border border-white/20 bg-[#15171b] p-4 sm:p-8 [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
                dangerouslySetInnerHTML={{ __html: stampPile(sampleStampCard(), 1040, 420) }}
            />
        </div>
    );
}
