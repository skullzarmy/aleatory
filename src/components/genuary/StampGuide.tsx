/** What a stamp card is for: how stamps are earned, what comes next, and the claim. */
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
    earnedStamps,
    STAMPS_TO_CLAIM,
    type StampCard,
    type StampGoal,
} from "@/lib/genuary-stamps";
import { StampArt, StampSlot } from "./StampArt";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const PANEL = "rounded-2xl border border-border bg-card-background";

/** Where the card stands against the claim, and when to come back for it. */
export function StampClaim({
    card,
    opens,
    ended,
}: {
    card: StampCard;
    /** The UTC date claiming opens, as `February 1, 2027`. */
    opens: string;
    ended: boolean;
}) {
    const earned = earnedStamps(card);
    const stamps = earned.length;
    const left = STAMPS_TO_CLAIM - stamps;
    const ready = left <= 0;
    let status = `${left} more ${left === 1 ? "stamp makes" : "stamps make"} this card ready to claim.`;
    if (ready && ended) status = `All set, with ${stamps} stamps.`;
    else if (ready) status = `All set for ${opens}, with ${stamps} stamps and counting.`;
    else if (ended) status = `This card closed the month with ${stamps} of ${STAMPS_TO_CLAIM}.`;

    return (
        <section
            aria-labelledby="stamp-claim-heading"
            className={`${PANEL} flex flex-col p-5 sm:p-6`}
        >
            <h2
                id="stamp-claim-heading"
                className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
            >
                {ended && !ready ? "A month in stamps" : "This card becomes a collectible"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {ended && !ready
                    ? "January is complete, and every stamp earned stays on this card."
                    : ended
                      ? "The month is complete and every stamp is in place. Claiming happens right here on this page: one click, one per wallet."
                      : `Come back on ${opens} at 00:00 UTC and claim it right here: one click, one per wallet, yours on chain with every stamp on it.`}
            </p>
            <div className="mt-auto pt-5">
                <div
                    aria-hidden
                    className="grid grid-cols-7 items-center gap-1.5 rounded-xl bg-[#15171b] p-2.5 sm:gap-2.5 sm:p-3.5"
                >
                    {Array.from({ length: STAMPS_TO_CLAIM }, (_, i) =>
                        earned[i] ? (
                            <StampArt
                                key={`${earned[i].kind}-${earned[i].day}`}
                                {...earned[i]}
                                tilt={earned[i].kind === "made" ? 14 : 3}
                            />
                        ) : (
                            <StampSlot key={i} day={null} tone="open" sealed={false} />
                        ),
                    )}
                </div>
                <p className="mt-2.5 text-sm font-semibold text-foreground">{status}</p>
                {!ready && !ended && (
                    <p className="mt-0.5 text-sm text-muted-foreground">
                        Any {STAMPS_TO_CLAIM} count, Made and Collected together.
                    </p>
                )}
            </div>
        </section>
    );
}

const entries = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

function goalCopy(goal: StampGoal): { title: string; text: string; href: string; link: string } {
    const day = `Day ${goal.day}`;
    const dayHref = `/genuary?day=${goal.day}#day-section`;
    if (goal.kind === "made") {
        return {
            title: `Make ${day}`,
            text: "Publish an entry before 00:00 UTC for today's Made stamp.",
            href: `/studio/new?genuary=${String(goal.day).padStart(2, "0")}`,
            link: "Open Studio",
        };
    }
    if (goal.kind === "gold") {
        return {
            title: "Today's gold is open",
            text:
                goal.entryCount > 0
                    ? goal.entryCount === 1
                        ? `Collect the first ${day} entry before 00:00 UTC.`
                        : `Collect one of the ${entries(goal.entryCount)} for ${day} before 00:00 UTC.`
                    : `Collect any ${day} entry before 00:00 UTC. New ones show up here as artists publish.`,
            href: dayHref,
            link: `See ${day}`,
        };
    }
    return {
        title: `${goal.daysOpen} past ${goal.daysOpen === 1 ? "day" : "days"} to fill`,
        text: `${day} has ${entries(goal.entryCount)} to pick from, and counts all month.`,
        href: dayHref,
        link: `See ${day}`,
    };
}

function GoalArt({ goal }: { goal: StampGoal }) {
    if (goal.kind === "made") return <StampArt kind="made" day={goal.day} seed="goal-made" />;
    if (goal.kind === "gold") {
        return <StampArt kind="collected" day={goal.day} seed={`goal-${goal.day}`} gold />;
    }
    return <StampSlot day={goal.day} tone="open" sealed={false} />;
}

/** The stamps within reach right now, the most pressing first. */
export function StampGoals({ goals }: { goals: readonly StampGoal[] }) {
    return (
        <section aria-labelledby="stamp-goals-heading" className={`${PANEL} p-5 sm:p-6`}>
            <h2
                id="stamp-goals-heading"
                className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
            >
                Next up
            </h2>
            {goals.length === 0 ? (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Every stamp open today is on the card. A new day opens at 00:00 UTC.
                </p>
            ) : (
                <ul className="mt-3 space-y-1">
                    {goals.map((goal) => {
                        const { title, text, href, link } = goalCopy(goal);
                        return (
                            <li key={goal.kind}>
                                <Link
                                    href={href}
                                    className={`group -mx-2 flex items-center gap-4 rounded-xl px-2 py-2 transition-colors hover:bg-accent ${FOCUS}`}
                                >
                                    <GoalArtFrame>
                                        <GoalArt goal={goal} />
                                    </GoalArtFrame>
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-foreground">
                                            {title}
                                        </span>
                                        <span className="block text-sm leading-snug text-muted-foreground">
                                            {text}
                                        </span>
                                    </span>
                                    <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-genuary">
                                        <span className="sr-only sm:not-sr-only">{link}</span>
                                        <ArrowRight className="h-4 w-4" aria-hidden />
                                    </span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

/** The dark backing a stamp is drawn for, at the size of a list row. */
function GoalArtFrame({ children }: { children: React.ReactNode }) {
    return <span className="block w-14 shrink-0 rounded-lg bg-[#15171b] p-1.5">{children}</span>;
}

const LEGEND = [
    {
        art: { kind: "made", day: 1, seed: "legend-made" },
        title: "Made",
        text: "Publish an entry on the day. Its seal is pressed over that day's corner.",
    },
    {
        art: { kind: "collected", day: 14, seed: "legend-collected" },
        title: "Collected",
        text: "Collect a piece another artist made for that day, any time in January. Mints, buys and accepted offers all count.",
    },
    {
        art: { kind: "collected", day: 14, seed: "legend-gold", gold: true },
        title: "Gold",
        text: "Collect it on the day itself, before 00:00 UTC.",
    },
] as const;

/** What earns each stamp, with a sample of each. */
export function StampLegend() {
    return (
        <section aria-labelledby="stamp-legend-heading">
            <h2
                id="stamp-legend-heading"
                className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
            >
                Two stamps a day
            </h2>
            <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
                {LEGEND.map((item) => (
                    <li key={item.title} className={`${PANEL} flex items-center gap-4 p-4`}>
                        <span className="block w-20 shrink-0 rounded-xl bg-[#15171b] p-2">
                            <StampArt {...item.art} />
                        </span>
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                                {item.text}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
