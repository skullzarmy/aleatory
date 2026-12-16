import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { tzktLink } from "@/lib/config";
import { getPublicChangesLog, safePublicRead } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    title: "Genuary changes log",
    description:
        "Every public change Aleatory makes to Genuary 2027 entries and results, as it happens.",
    alternates: { canonical: "/genuary/changes" },
};

const ACTION_LABEL: Record<string, string> = {
    "blocklist.add": "Blocklisted",
    "blocklist.remove": "Unblocked",
    "ineligible.add": "Ineligible wallet added",
    "ineligible.remove": "Ineligible wallet removed",
    "day.close": "Day closed",
    "day.reopen": "Day reopened",
    "prize.forfeit": "Prize forfeited",
    "pick.publish": "Pick published",
    "pick.decline": "Grand prize declined",
    "payout.record": "Payout confirmed",
    "payout.resolve": "Payout resolved",
    "prompts.publish": "Prompts published",
    "cup.ineligible.add": "Cup ineligible added",
    "cup.ineligible.remove": "Cup ineligible removed",
    "cup.link": "Wallets linked",
    "cup.unlink": "Wallets unlinked",
    "cup.disqualify": "Wallet disqualified",
    "cup.reinstate": "Wallet reinstated",
    "cup.exclude": "Transaction excluded",
    "cup.restore": "Transaction restored",
    "cup.finalize": "Collector's Cup finalized",
    "cup.reopen": "Collector's Cup reopened",
    "cup.forfeit": "Collector's Cup passed",
};

export default async function GenuaryChangesPage() {
    const { data: changes, degraded } = await safePublicRead(
        "changes:log",
        () => getPublicChangesLog(),
        [],
    );

    return (
        <div className="mx-auto max-w-4xl px-4 py-10 sm:py-12">
            <Link
                href="/genuary"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-genuary"
            >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Genuary 2027
            </Link>

            <header className="mt-5 border-b border-border pb-6">
                <h1 className="text-3xl font-bold tracking-tight text-foreground">
                    Genuary changes log
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
                    Every public change Aleatory makes to Genuary entries and results, as it
                    happens.
                </p>
            </header>

            {degraded && (
                <p
                    role="status"
                    className="mt-6 rounded-xl border border-border bg-card-background px-4 py-3 text-sm text-muted-foreground"
                >
                    Live Genuary event data is temporarily unavailable. Check back shortly.
                </p>
            )}

            {changes.length === 0 ? (
                <p className="mt-8 rounded-xl border border-border bg-card-background p-6 text-sm text-muted-foreground">
                    No public changes recorded yet.
                </p>
            ) : (
                <ol className="mt-6 divide-y divide-border rounded-xl border border-border bg-card-background">
                    {changes.map((item, idx) => (
                        <li key={`${item.at}-${item.target}-${idx}`} className="p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="rounded border border-border bg-muted/60 px-2 py-0.5 text-xs font-semibold text-foreground">
                                    {ACTION_LABEL[item.action] ?? item.action}
                                </span>
                                <time
                                    dateTime={item.at}
                                    className="font-mono text-xs text-muted-foreground"
                                >
                                    {item.at}
                                </time>
                            </div>
                            <p className="mt-2 text-sm font-medium text-foreground">
                                {item.summary}
                            </p>
                            {item.detail && (
                                <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
                            )}
                            {item.opHash && (
                                <p className="mt-1.5 text-xs">
                                    <a
                                        href={tzktLink(item.opHash)}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 font-mono text-genuary underline underline-offset-4 hover:opacity-80"
                                    >
                                        {item.opHash}
                                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </a>
                                </p>
                            )}
                        </li>
                    ))}
                </ol>
            )}
        </div>
    );
}
