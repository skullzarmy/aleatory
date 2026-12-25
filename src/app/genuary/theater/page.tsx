import type { Metadata } from "next";
import Link from "next/link";
import { ReadFailed } from "@/components/ReadFailed";
import { Theater } from "@/components/genuary/Theater";
import { BRAND } from "@/lib/config";
import { getGenuaryClockState } from "@/lib/genuary";
import { getCupWindowDates } from "@/lib/genuary-cup-visibility";
import { theaterPlaylist } from "@/lib/genuary-playlist";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

const DESCRIPTION =
    "Every Genuary 2027 entry on Aleatory, running live, one after another. Put it on the big screen and let it play.";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/theater" },
    title: "Theater · Genuary 2027",
    description: DESCRIPTION,
    openGraph: {
        type: "website",
        title: "Theater · Genuary 2027",
        description: DESCRIPTION,
        url: `${BRAND.url}/genuary/theater`,
    },
};

export default async function GenuaryTheaterPage() {
    const windowStartIso = getGenuaryWindowStartIso();
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), windowStartIso);
    const entries = await theaterPlaylist().catch(() => null);
    if (!entries) return <ReadFailed />;

    return (
        <div className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:py-14">
            <header className="space-y-4">
                <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                    Genuary 2027
                </p>
                <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-5xl">
                    Theater
                </h1>
                <p className="max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                    Every Genuary entry, running live, one after another. Each turn on stage is a
                    fresh version nobody has seen before. Put it on the big screen and let it play.
                </p>
            </header>

            {entries.length > 0 ? (
                <Theater entries={entries} />
            ) : (
                <div className="rounded-2xl border border-dashed border-border bg-card-background p-8 text-center sm:p-12">
                    <p className="text-lg font-semibold text-foreground">
                        {clock.phase === "before"
                            ? `Doors open ${getCupWindowDates(windowStartIso).startDate} at 00:00 UTC.`
                            : "The first entry opens the show."}
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                        Entries take the stage as soon as they are published.{" "}
                        <Link
                            href="/genuary#how-to-enter"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                        >
                            How to enter
                        </Link>
                    </p>
                </div>
            )}
        </div>
    );
}
