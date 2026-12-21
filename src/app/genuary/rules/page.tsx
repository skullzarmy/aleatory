import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RULES_LINK_CLASS, RulesClause, RulesSection } from "@/components/genuary/RulesClause";
import {
    GENUARY_DAILY_PRIZE_TEZ,
    GENUARY_DAYS,
    GENUARY_GRAND_PRIZE_TEZ,
    GENUARY_TAG,
    GENUARY_WEEKLY_PRIZE_TEZ,
    getGenuaryAwardsForWindow,
} from "@/lib/genuary";
import { formatUtcLongDate, getCupWindowDates, isRulesVisible } from "@/lib/genuary-cup-visibility";
import { getGenuaryWindowStartIso } from "@/lib/genuary-store";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/rules" },
    title: "Genuary 2027 Official Rules",
    description:
        "Official rules for Genuary 2027 on Aleatory: a daily random draw, four weekly jury picks and a grand prize, from a 3,000 tez prize pool provided by Art on Tezos.",
    openGraph: {
        type: "website",
        title: "Genuary 2027 Official Rules",
        description:
            "Official rules for Genuary 2027 on Aleatory: a daily random draw, four weekly jury picks and a grand prize, from a 3,000 tez prize pool provided by Art on Tezos.",
    },
};

const RULES_AS_OF = "December 21, 2026";
const PRIZE_POOL_TEZ = 3_000;
const WEEKLY_PICKS = 4;
const CONTACT_EMAIL = "genuary27@aleatory.art";

function tez(amount: number): string {
    return `${amount.toLocaleString("en-US")} tez`;
}

function joinDates(dates: readonly string[]): string {
    if (dates.length <= 1) return dates.join("");
    return `${dates.slice(0, -1).join(", ")} and ${dates[dates.length - 1]}`;
}

export default function GenuaryRulesPage() {
    // Until the Official Rules go live, a typed /genuary/rules lands where the
    // Rules tab points. `redirect` here is a temporary 307.
    if (!isRulesVisible()) redirect("/docs/genuary-tags");

    const windowStartIso = getGenuaryWindowStartIso();
    const dates = getCupWindowDates(windowStartIso);
    const awards = getGenuaryAwardsForWindow(windowStartIso);
    const weeklyDates = awards
        .filter((a) => a.id !== "grand")
        .map((a) => formatUtcLongDate(a.votingEndIso));
    const grandAward = awards.find((a) => a.id === "grand");
    const grandDate = grandAward ? formatUtcLongDate(grandAward.votingEndIso) : "";
    const dailyTotal = GENUARY_DAILY_PRIZE_TEZ * GENUARY_DAYS;
    const weeklyTotal = GENUARY_WEEKLY_PRIZE_TEZ * WEEKLY_PICKS;
    const reserve = PRIZE_POOL_TEZ - dailyTotal - weeklyTotal - GENUARY_GRAND_PRIZE_TEZ;

    const contact = (
        <a href={`mailto:${CONTACT_EMAIL}`} className={RULES_LINK_CLASS}>
            {CONTACT_EMAIL}
        </a>
    );

    return (
        <div className="mx-auto max-w-3xl px-4 py-10 sm:py-12">
            <article className="space-y-8 text-sm leading-relaxed text-foreground sm:text-base">
                <header className="border-b border-border pb-6">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        Genuary 2027 Official Rules
                    </h1>
                    <p className="mt-2 font-mono text-xs text-muted-foreground">
                        Last updated {RULES_AS_OF}
                    </p>
                    <p className="mt-4 font-semibold uppercase tracking-wide text-foreground">
                        No purchase necessary to enter or win the daily draw. Every entry, free or
                        on chain, has an equal chance. Void where prohibited.
                    </p>
                    <p className="mt-4 text-muted-foreground">
                        Genuary 2027 on Aleatory (the &quot;Event&quot;) offers two kinds of prize:
                        a daily random draw, which is a sweepstakes decided by chance, and jury
                        awards, which are a contest decided by judging. The Event is sponsored by
                        Art on Tezos and administered by Aleatory. Participation in the Event is
                        governed by these Official Rules, and the decisions of the Administrator and
                        the jury are final.
                    </p>
                </header>

                <RulesSection title="1. Sponsor and administrator">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="1.1">
                            The prizes are provided by Art on Tezos (the &quot;Sponsor&quot;).
                        </RulesClause>
                        <RulesClause number="1.2">
                            The Event is administered by Aleatory (the &quot;Administrator&quot;),
                            which counts entries, runs the daily draw, publishes results and pays
                            prizes on the Sponsor&apos;s behalf.
                        </RulesClause>
                        <RulesClause number="1.3">Contact: {contact}.</RulesClause>
                        <RulesClause number="1.4">
                            The Collector&apos;s Cup is a separate promotion sponsored by FAFOlab
                            and governed by the{" "}
                            <Link href="/genuary/cup/rules" className={RULES_LINK_CLASS}>
                                Collector&apos;s Cup Official Rules
                            </Link>
                            .
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="2. Eligibility">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="2.1">
                            The Event is open to individuals who are at least 18 years old, or the
                            age of majority in their place of residence if that is higher, at the
                            time of entry.
                        </RulesClause>
                        <RulesClause number="2.2">
                            Entrants must reside in a jurisdiction where the Event is lawful, be
                            clear of all government sanctions lists, including the U.S. OFAC
                            Specially Designated Nationals list, and reside outside comprehensively
                            sanctioned countries and regions.
                        </RulesClause>
                        <RulesClause number="2.3">
                            The following people are ineligible for every prize: members of the
                            Genuary 2027 organizing committee and jury, owners and staff of the
                            Sponsor and the Administrator, and members of their immediate
                            households.
                        </RulesClause>
                        <RulesClause number="2.4">
                            Invited artists are eligible for every prize on the same terms as all
                            other entrants.
                        </RulesClause>
                        <RulesClause number="2.5">
                            Each entrant is responsible for confirming that entering is lawful where
                            they live.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="3. Entry period">
                    <p className="text-muted-foreground">
                        The Event runs from 00:00:00 UTC on {dates.startDate} through 23:59:59 UTC
                        on {dates.lastDayDate} (the &quot;Entry Period&quot;). Each UTC calendar day
                        of the Entry Period is an &quot;Event Day&quot;, numbered 1 to{" "}
                        {GENUARY_DAYS}. The cutoff for Event Day N (the &quot;Day N Cutoff&quot;) is
                        00:00:00 UTC on the following calendar day. Tezos block timestamps are the
                        official clock.
                    </p>
                </RulesSection>

                <RulesSection title="4. How to enter">
                    <p className="text-muted-foreground">
                        There are two methods of entry. Both give the same chance in the daily draw.
                    </p>
                    <h3 className="pt-1 font-semibold text-foreground">
                        Method A: On-chain entry (daily draw and jury awards)
                    </h3>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="4.1">
                            <p>
                                Publish a generator on Aleatory that meets both of the following
                                conditions:
                            </p>
                            <ol className="mt-2 space-y-1.5 pl-4">
                                <li>
                                    (a) its code is sealed on chain during Event Day N, as shown by
                                    the timestamp of the block that sealed it (for most generators,
                                    the block that published it); and
                                </li>
                                <li>
                                    (b) it carries the tag{" "}
                                    <code className="font-mono text-foreground">{GENUARY_TAG}</code>{" "}
                                    or{" "}
                                    <code className="font-mono text-foreground">genuary2027</code>{" "}
                                    in its metadata at the Day N Cutoff block, matched as described
                                    in the entry specification at{" "}
                                    <Link href="/docs/genuary-tags" className={RULES_LINK_CLASS}>
                                        aleatory.art/docs/genuary-tags
                                    </Link>
                                    .
                                </li>
                            </ol>
                        </RulesClause>
                        <RulesClause number="4.2">
                            A day tag such as{" "}
                            <code className="font-mono text-foreground">day-07</code> is optional
                            and organizes entries for browsing. Each generator counts for the Event
                            Day on which its code was sealed.
                        </RulesClause>
                        <RulesClause number="4.3">
                            Each generator counts once, for its Event Day. Generators on the
                            Administrator&apos;s published blocklist at{" "}
                            <a href="/genuary/blocklist.json" className={RULES_LINK_CLASS}>
                                aleatory.art/genuary/blocklist.json
                            </a>{" "}
                            are removed from entry.
                        </RulesClause>
                        <RulesClause number="4.4">
                            For a collaboration, every creator wallet confirmed on chain at the Day
                            N Cutoff is an entrant.
                        </RulesClause>
                        <RulesClause number="4.5">
                            A wallet enters each daily draw once, however many generators it
                            publishes for that Event Day.
                        </RulesClause>
                        <RulesClause number="4.6">
                            Publishing on the Tezos blockchain requires a network storage fee, paid
                            to the Tezos network. Method B provides free entry to the daily draw.
                        </RulesClause>
                    </ol>
                    <h3 className="pt-2 font-semibold text-foreground">
                        Method B: Free entry (daily draw only)
                    </h3>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="4.7">
                            <p>Before the Day N Cutoff, send an email to {contact} with:</p>
                            <ol className="mt-2 space-y-1.5 pl-4">
                                <li>
                                    (a) the subject line{" "}
                                    <code className="font-mono text-foreground">Genuary Day N</code>{" "}
                                    (for example,{" "}
                                    <code className="font-mono text-foreground">Genuary Day 7</code>
                                    );
                                </li>
                                <li>(b) a Tezos wallet address to receive a prize; and</li>
                                <li>
                                    (c) a link to an original work you made in response to the Day N
                                    theme, posted publicly anywhere.
                                </li>
                            </ol>
                        </RulesClause>
                        <RulesClause number="4.8">
                            Each person may make one free entry per Event Day. A person who enters
                            by both methods on the same Event Day is entered once.
                        </RulesClause>
                        <RulesClause number="4.9">
                            Free entries are drawn with the same weight as on-chain entries. Each
                            day&apos;s free-entry wallet addresses are published with that
                            day&apos;s draw result.
                        </RulesClause>
                        <RulesClause number="4.10">
                            Jury awards are judged on on-chain entries made under Method A.
                        </RulesClause>
                    </ol>
                    <h3 className="pt-2 font-semibold text-foreground">Tools and originality</h3>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="4.11">
                            Any tools may be used, including AI-assisted code. Entrants are
                            encouraged to say how a piece was made.
                        </RulesClause>
                        <RulesClause number="4.12">
                            Each entry must be the entrant&apos;s own original work and must respect
                            the rights of others.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="5. Prizes">
                    <ol className="space-y-3 text-muted-foreground">
                        <RulesClause number="5.1">
                            <p>The Event awards the following prizes:</p>
                            <div
                                className="mt-3 overflow-x-auto rounded-xl border border-border bg-card-background"
                                tabIndex={0}
                                role="region"
                                aria-label="Genuary 2027 prizes"
                            >
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                            <th scope="col" className="px-4 py-3">
                                                Prize
                                            </th>
                                            <th scope="col" className="px-4 py-3">
                                                Number
                                            </th>
                                            <th scope="col" className="px-4 py-3">
                                                Each
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/70 text-muted-foreground">
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Daily draw
                                            </td>
                                            <td className="px-4 py-3">
                                                {GENUARY_DAYS}, one per Event Day
                                            </td>
                                            <td className="px-4 py-3">
                                                {tez(GENUARY_DAILY_PRIZE_TEZ)}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Weekly jury pick
                                            </td>
                                            <td className="px-4 py-3">{WEEKLY_PICKS}</td>
                                            <td className="px-4 py-3">
                                                {tez(GENUARY_WEEKLY_PRIZE_TEZ)}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Grand prize
                                            </td>
                                            <td className="px-4 py-3">1</td>
                                            <td className="px-4 py-3">
                                                {tez(GENUARY_GRAND_PRIZE_TEZ)}
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </RulesClause>
                        <RulesClause number="5.2">
                            The Sponsor provides a prize pool of {tez(PRIZE_POOL_TEZ)}:{" "}
                            {tez(dailyTotal)} for the daily draw, {tez(weeklyTotal)} for the weekly
                            jury picks, {tez(GENUARY_GRAND_PRIZE_TEZ)} for the grand prize and a
                            reserve of {tez(reserve)} for transfer fees. The Sponsor transfers the
                            full prize pool to Aleatory&apos;s Genuary 2027 payout wallet, and every
                            prize is paid from that wallet. The balance of the reserve after the
                            final weekly payout is added to the grand prize.
                        </RulesClause>
                        <RulesClause number="5.3">
                            Prizes are paid in tez (XTZ). Prize amounts are fixed in tez. The value
                            of tez changes over time.
                        </RulesClause>
                        <RulesClause number="5.4">
                            Each prize is paid to the winning wallet as stated in these rules. The
                            Sponsor may substitute a prize of equal or greater value.
                        </RulesClause>
                        <RulesClause number="5.5">
                            Fees paid to invited artists for commissioned work are separate from the
                            prize pool.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="6. Daily draw">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="6.1">
                            The daily draw for Event Day N includes every eligible entrant for that
                            Event Day, by Method A or Method B.
                        </RulesClause>
                        <RulesClause number="6.2">
                            Each wallet may win the daily draw up to two times. Before each draw,
                            the Administrator removes wallets that have won twice, jury members and
                            disqualified wallets, as listed in the public ineligible file at{" "}
                            <a href="/genuary/ineligible.json" className={RULES_LINK_CLASS}>
                                aleatory.art/genuary/ineligible.json
                            </a>
                            .
                        </RulesClause>
                        <RulesClause number="6.3">
                            The Administrator draws the winner at random from the eligible entrants
                            for Event Day N, seeded by the hash of the first Tezos block whose
                            timestamp is at or after the Day N Cutoff, by the method published at{" "}
                            <Link href="/docs/genuary-draw" className={RULES_LINK_CLASS}>
                                aleatory.art/docs/genuary-draw
                            </Link>
                            .
                        </RulesClause>
                        <RulesClause number="6.4">
                            The odds of winning depend on the number of eligible entrants for that
                            Event Day.
                        </RulesClause>
                        <RulesClause number="6.5">
                            When an Event Day has no eligible entrants, its prize is added to the
                            next Event Day&apos;s draw. The prize for Event Day {GENUARY_DAYS} is
                            then added to the grand prize.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="7. Jury awards">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="7.1">
                            Jury awards are open to eligible on-chain entries made under Method A,
                            including entries by invited artists.
                        </RulesClause>
                        <RulesClause number="7.2">
                            The Administrator announces the jury on the{" "}
                            <Link href="/genuary" className={RULES_LINK_CLASS}>
                                Genuary 2027 page
                            </Link>
                            .
                        </RulesClause>
                        <RulesClause number="7.3">
                            The jury picks one entry from each of four periods: Event Days 1 to 7, 8
                            to 14, 15 to 21, and 22 to {GENUARY_DAYS}.
                        </RulesClause>
                        <RulesClause number="7.4">
                            The grand prize is chosen from the four weekly winners and up to three
                            further entries flagged by each juror during the Entry Period.
                        </RulesClause>
                        <RulesClause number="7.5">
                            Entries are judged on four criteria of equal weight: response to a
                            Genuary 2027 theme, from the Event&apos;s theme list or the main Genuary
                            list; originality; craft and technical execution; and visual impact.
                        </RulesClause>
                        <RulesClause number="7.6">
                            Each juror ranks a top three, scored 3, 2 and 1 points, and the entry
                            with the highest total wins. A tie goes to the entry with more
                            first-place votes, then to jury discussion. When the jury remains tied,
                            the prize is split equally.
                        </RulesClause>
                        <RulesClause number="7.7">
                            A juror with a conflict of interest in an entry abstains from scoring
                            it, and that entry&apos;s score is scaled to a full jury.
                        </RulesClause>
                        <RulesClause number="7.8">
                            An entrant may win more than one jury award. The Administrator announces
                            each pick with a short note from the jury.
                        </RulesClause>
                        <RulesClause number="7.9">
                            Each weekly winner also earns a permanent Genuary Honors 2027 Weekly
                            Honor badge on their profile, on Aleatory and on hack.tez. The grand
                            prize winner also earns a permanent Genuary Honors 2027 Grand Honor
                            badge on their profile, on Aleatory and on hack.tez. The hack.tez badge
                            appears once the winner has claimed a free hack.tez subdomain.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="8. Results, payouts and taxes">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="8.1">
                            Results are published on the{" "}
                            <Link href="/genuary" className={RULES_LINK_CLASS}>
                                Genuary 2027 page
                            </Link>
                            : each daily draw within one hour of its Day N Cutoff; the weekly picks
                            on {joinDates(weeklyDates)}, after three days of jury voting following
                            each period; and the grand prize on {grandDate}.
                        </RulesClause>
                        <RulesClause number="8.2">
                            Prizes are sent to the winning wallet from Aleatory&apos;s Genuary 2027
                            payout wallet in batches. Each period&apos;s daily draw prizes are paid
                            with that period&apos;s weekly pick, on the day the pick is announced.
                            The grand prize is paid on the day it is announced. Each payout links to
                            its transaction on the Genuary 2027 page. Payouts are subject to section
                            8.4.
                        </RulesClause>
                        <RulesClause number="8.3">
                            In the daily draw, each confirmed creator of a collaboration is a
                            separate entrant, and the drawn wallet receives the full prize. A jury
                            award for a collaboration is split equally among its confirmed creators,
                            unless they jointly instruct the Administrator otherwise in writing.
                        </RulesClause>
                        <RulesClause number="8.4">
                            Before payout, the Administrator may ask a winner to confirm eligibility
                            under section 2. The winner has 14 days from the request to confirm.
                            After 14 days without confirmation, or on a finding of ineligibility,
                            the prize is added to the next daily draw, or to the grand prize after
                            Event Day {GENUARY_DAYS}.
                        </RulesClause>
                        <RulesClause number="8.5">
                            Winners are responsible for any taxes on their prizes.
                        </RulesClause>
                        <RulesClause number="8.6">
                            <strong className="font-semibold text-foreground">
                                Prize payouts require only the winning wallet address. Any request
                                to log in, connect a wallet, pay a fee or share a recovery phrase in
                                connection with a prize comes from an impostor.
                            </strong>
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="9. Conduct and disqualification">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="9.1">
                            <p>
                                The Administrator may disqualify an entrant or an entry for any of
                                the following:
                            </p>
                            <ol className="mt-2 space-y-1.5 pl-4">
                                <li>
                                    (a) using several wallets, identities or free-entry emails to
                                    gain extra chances in the daily draw;
                                </li>
                                <li>
                                    (b) an entry that infringes the rights of others, copies another
                                    work, or contains hateful, sexual or illegal content;
                                </li>
                                <li>
                                    (c) tampering with the Event, the daily draw or the Aleatory
                                    website, or any attempt to manipulate results; or
                                </li>
                                <li>(d) any breach of these rules.</li>
                            </ol>
                        </RulesClause>
                        <RulesClause number="9.2">
                            Each disqualification is published with its reason and listed in the
                            public ineligible file used for the daily draw.
                        </RulesClause>
                        <RulesClause number="9.3">
                            A prize withheld for a disqualification after the win is added to the
                            next daily draw, or to the grand prize after Event Day {GENUARY_DAYS},
                            as in 8.4.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="10. Ownership and use of entries">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="10.1">
                            Entrants keep all rights to their work.
                        </RulesClause>
                        <RulesClause number="10.2">
                            By entering, each entrant grants the Sponsor and the Administrator
                            permission to show the entry, the entrant&apos;s name or handle and
                            wallet address on the Event pages and in posts about the Event, with
                            credit and without payment. Sales of the work remain the entrant&apos;s.
                        </RulesClause>
                        <RulesClause number="10.3">
                            Work published on a public blockchain is public and remains on chain
                            permanently.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="11. Privacy">
                    <p className="text-muted-foreground">
                        The Sponsor and the Administrator use free-entry emails and eligibility
                        information solely to run the Event and pay prizes. Wallet addresses of
                        entrants and winners are published with the results. Aleatory&apos;s{" "}
                        <Link href="/terms/privacy" className={RULES_LINK_CLASS}>
                            Privacy Policy
                        </Link>{" "}
                        applies.
                    </p>
                </RulesSection>

                <RulesSection title="12. Changes and disputes">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="12.1">
                            If blockchain, network, indexer or website failures, or other events
                            beyond the Administrator&apos;s reasonable control, prevent the Event
                            from running as planned, the Sponsor may modify, suspend or end the
                            Event and award prizes from eligible entries received before the
                            disruption, with notice on this page.
                        </RulesClause>
                        <RulesClause number="12.2">
                            Any change to these rules is posted on this page with a new &quot;last
                            updated&quot; date.
                        </RulesClause>
                        <RulesClause number="12.3">
                            Questions about entries, draws or awards go to {contact}. The
                            Administrator&apos;s decisions on entries, eligibility and draws, and
                            the jury&apos;s decisions on awards, are final.
                        </RulesClause>
                    </ol>
                </RulesSection>

                <RulesSection title="13. General terms">
                    <ol className="space-y-2.5 text-muted-foreground">
                        <RulesClause number="13.1">
                            Entrants accept the risk of blockchain, network, wallet, indexer and
                            website failures, lost or late email, and their own transaction errors.
                        </RulesClause>
                        <RulesClause number="13.2">
                            To the extent the law allows, entrants release the Sponsor, the
                            Administrator, the jury and the organizing committee from liability
                            arising from the Event or any prize.
                        </RulesClause>
                        <RulesClause number="13.3">
                            These rules are governed by the laws of the State of California.
                        </RulesClause>
                        <RulesClause number="13.4">
                            If any provision of these rules is held invalid, the remaining
                            provisions stay in effect. The English version of these rules controls.
                        </RulesClause>
                    </ol>
                </RulesSection>
            </article>
        </div>
    );
}
