/** What a stamp card is for: how stamps are earned, what comes next, and the claim. */
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { GENUARY_DAYS } from "@/lib/genuary";
import {
    earnedStamps,
    STAMPS_TO_CLAIM,
    type StampCard,
    type StampGoal,
} from "@/lib/genuary-stamps";
import { ByViewer } from "./ByViewer";
import { ClaimLine } from "./ClaimLine";
import { StampArt, StampSlot } from "./StampArt";

const FOCUS =
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-genuary focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const PANEL = "rounded-2xl border border-border bg-card-background";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Where the card stands against the claim, and when to come back for it. */
export function StampClaim({
    card,
    name,
    opens,
    ended,
}: {
    card: StampCard;
    name: string;
    /** The UTC date claiming opens, as `February 1`. */
    opens: string;
    ended: boolean;
}) {
    const earned = earnedStamps(card);
    const stamps = earned.length;
    const left = STAMPS_TO_CLAIM - stamps;
    const ready = left <= 0;
    const say = (own: string, others: string) => (
        <ByViewer wallet={card.wallet} own={own} others={others} />
    );

    let body: ReactNode = <ClaimLine opens={opens} ended={false} />;
    let status: ReactNode = `${plural(left, "more stamp")} to go`;
    if (ended && ready) {
        const soon = "Your free claim opens soon, right here on this page.";
        body = say(
            `You did it. ${soon}`,
            `${name} did it. The free claim opens soon, right here on this page.`,
        );
        status = `${stamps} stamps. Nice work.`;
    } else if (ended) {
        body = say(
            "Thanks for playing. Your stamps are here to stay.",
            "These stamps are here to stay.",
        );
        const count = plural(stamps, "stamp");
        status = say(`You finished with ${count}.`, `${name} finished with ${count}.`);
    } else if (ready) {
        status = say(
            "You've got it. Every stamp from here makes your card better.",
            `${name} has it. Every stamp from here makes the card better.`,
        );
    }

    return (
        <section
            aria-labelledby="stamp-claim-heading"
            className={`${PANEL} flex flex-col p-5 sm:p-6`}
        >
            <h2
                id="stamp-claim-heading"
                className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
            >
                {ended && !ready ? "That's a wrap on January" : "Turn this card into an NFT"}
            </h2>
            <p className="mt-2 text-pretty text-base font-medium leading-relaxed text-foreground">
                {body}
            </p>
            {!ended && (
                <p className="mt-1 text-sm text-muted-foreground">Opens {opens} at 00:00 UTC.</p>
            )}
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
                        Made and Collected stamps both count.
                    </p>
                )}
            </div>
        </section>
    );
}

function goalCopy(
    goal: StampGoal,
    wallet: string,
): { title: string; text: ReactNode; href: string; link: string } {
    const day = `Day ${goal.day}`;
    const dayHref = `/genuary?day=${goal.day}#day-section`;
    if (goal.kind === "made") {
        return {
            title: `Make something for ${day}`,
            text: "Publish before 00:00 UTC to get today's stamp.",
            href: `/studio/new?genuary=${String(goal.day).padStart(2, "0")}`,
            link: "Open Studio",
        };
    }
    if (goal.kind === "gold") {
        return {
            title: "Go for gold",
            text:
                goal.entryCount === 1
                    ? `Collect the first ${day} piece before 00:00 UTC.`
                    : `Collect a ${day} piece before 00:00 UTC. ${
                          goal.entryCount > 0
                              ? `${goal.entryCount} to choose from.`
                              : "The first ones are on the way."
                      }`,
            href: dayHref,
            link: `See ${day}`,
        };
    }
    const choice = `${day} has ${plural(goal.entryCount, "piece")} to choose from.`;
    return {
        title: "Missed a day? Go back for it.",
        text: (
            <ByViewer
                wallet={wallet}
                own={`You have ${plural(goal.daysOpen, "open day")}. ${choice}`}
                others={choice}
            />
        ),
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
export function StampGoals({
    wallet,
    name,
    today,
    goals,
}: {
    wallet: string;
    name: string;
    today: number;
    goals: readonly StampGoal[];
}) {
    const next = today < GENUARY_DAYS ? `Day ${today + 1} opens at 00:00 UTC.` : "What a month.";
    return (
        <section aria-labelledby="stamp-goals-heading" className={`${PANEL} p-5 sm:p-6`}>
            <h2
                id="stamp-goals-heading"
                className="text-lg font-semibold tracking-tight text-foreground sm:text-xl"
            >
                What&apos;s next
            </h2>
            {goals.length === 0 ? (
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    <ByViewer
                        wallet={wallet}
                        own={`You're all caught up. ${next}`}
                        others={`${name} is all caught up. ${next}`}
                    />
                </p>
            ) : (
                <ul className="mt-3 space-y-1">
                    {goals.map((goal) => {
                        const { title, text, href, link } = goalCopy(goal, wallet);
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
                                        <span className="block text-pretty text-sm leading-snug text-muted-foreground">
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
function GoalArtFrame({ children }: { children: ReactNode }) {
    return <span className="block w-14 shrink-0 rounded-lg bg-[#15171b] p-1.5">{children}</span>;
}

const LEGEND = [
    {
        art: { kind: "made", day: 1, seed: "legend-made" },
        title: "Made",
        text: "Publish a Genuary piece on its day.",
    },
    {
        art: { kind: "collected", day: 14, seed: "legend-collected" },
        title: "Collected",
        text: "Collect another artist's piece from that day, any time in January.",
    },
    {
        art: { kind: "collected", day: 14, seed: "legend-gold", gold: true },
        title: "Gold",
        text: "Collect it on the day itself.",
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
                How to get stamps
            </h2>
            <ul className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
                {LEGEND.map((item) => (
                    <li key={item.title} className={`${PANEL} flex items-center gap-4 p-4`}>
                        <span className="block w-20 shrink-0 rounded-xl bg-[#15171b] p-2">
                            <StampArt {...item.art} />
                        </span>
                        <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                            <p className="mt-0.5 text-pretty text-sm leading-relaxed text-muted-foreground">
                                {item.text}
                            </p>
                        </div>
                    </li>
                ))}
            </ul>
        </section>
    );
}
