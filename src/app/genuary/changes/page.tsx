import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { tzktLink } from "@/lib/config";
import { formatUtcLongDate, formatUtcMinute } from "@/lib/genuary-cup-visibility";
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
    "cup.ineligible.add": "Cup ineligible added",
    "cup.ineligible.remove": "Cup ineligible removed",
    "cup.disqualify": "Wallet disqualified",
    "cup.reinstate": "Wallet reinstated",
    "cup.exclude": "Transaction excluded",
    "cup.restore": "Transaction restored",
    "cup.finalize": "Collector's Cup finalized",
    "cup.reopen": "Collector's Cup reopened",
    "cup.forfeit": "Collector's Cup passed",
    "rules.update": "Rules updated",
};

interface StaticChangeEntry {
    readonly at: string;
    readonly action: string;
    readonly target: string;
    readonly summary: string;
    readonly detail?: string;
    readonly opHash?: string;
}

const STATIC_RULES_CHANGES: readonly StaticChangeEntry[] = [
    {
        at: "2026-12-27",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules 2.3 updated: members of the organizing committee can enter and win.",
    },
    {
        at: "2026-12-27",
        action: "rules.update",
        target: "cup-rules",
        summary:
            "Collector's Cup rules 2.3 updated: members of the organizing committee can take part and win.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "cup-rules",
        summary:
            "Collector's Cup rules 6.1, 7.2 and 10 updated: every wallet is counted on its own.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules 5.2 updated: the balance of the reserve covers network fees and incidental costs of the Event.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules 6.3 and 8.1 updated: each daily draw is published on the Genuary 2027 page once it is recorded.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules 7.7 updated: the Administrator announces each jury pick with a short note.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules 7.4 updated: the grand prize is chosen from all eligible entries of the Event.",
    },
    {
        at: "2026-12-26",
        action: "rules.update",
        target: "rules",
        summary:
            "Official Rules section 7 updated: jury scores are the sum of each juror's 3, 2 and 1 points.",
    },
    {
        at: "2026-12-22",
        action: "rules.update",
        target: "cup-rules",
        summary:
            "Collector's Cup rules 6.3, 7.4 and 10 updated: removed transactions are shown on each wallet's Cup page.",
    },
];

export default async function GenuaryChangesPage() {
    const { data: dynamicChanges, degraded } = await safePublicRead(
        "changes:log",
        () => getPublicChangesLog(),
        [],
    );
    const changes: StaticChangeEntry[] = [...dynamicChanges, ...STATIC_RULES_CHANGES].sort(
        (a, b) => Date.parse(b.at) - Date.parse(a.at),
    );

    return (
        <div className="mx-auto max-w-4xl px-4 py-10 sm:py-12">
            <header className="border-b border-border pb-6">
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
                                    {item.at.length > 10
                                        ? formatUtcMinute(item.at)
                                        : formatUtcLongDate(item.at)}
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
