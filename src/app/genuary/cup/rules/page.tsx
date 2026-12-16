import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { isCupVisible } from "@/lib/genuary-cup-visibility";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/cup/rules" },
    title: "Collector's Cup Official Rules · Genuary 2027",
    description:
        "Official rules for the Genuary 2027 Collector's Cup on Aleatory: 400 tez to the collector with the highest qualifying spend on Genuary pieces in January 2027, sponsored by FAFOlab and administered by Aleatory.",
};

const RULES_AS_OF = "December 16, 2026";

const LINK_CLASS = "font-medium text-foreground underline underline-offset-4 hover:text-genuary";

function Clause({ number, children }: { number: string; children: ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="w-9 shrink-0 pt-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
                {number}
            </span>
            <div className="min-w-0 flex-1">{children}</div>
        </li>
    );
}

export default function GenuaryCupRulesPage() {
    if (!isCupVisible()) notFound();

    return (
        <div className="mx-auto max-w-3xl px-4 py-10 sm:py-12">
            <Link
                href="/genuary/cup"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-genuary"
            >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to the Collector&apos;s Cup
            </Link>

            <article className="mt-6 space-y-8 text-sm leading-relaxed text-foreground sm:text-base">
                <header className="border-b border-border pb-6">
                    <h1 className="text-3xl font-bold tracking-tight text-foreground">
                        Collector&apos;s Cup Official Rules
                    </h1>
                    <p className="mt-2 font-mono text-xs text-muted-foreground">
                        Last updated {RULES_AS_OF}
                    </p>
                    <p className="mt-4 text-muted-foreground">
                        The Genuary 2027 Collector&apos;s Cup (the &quot;Cup&quot;) awards 400 tez
                        to the eligible collector with the highest qualifying spend on Genuary 2027
                        pieces on Aleatory during January 2027. The Cup is sponsored by FAFOlab and
                        administered by Aleatory. Participation in the Cup is governed by these
                        Official Rules.
                    </p>
                </header>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        1. Sponsor and administrator
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="1.1">
                            The Cup is sponsored by FAFOlab, operated by skllzarmy (the
                            &quot;Sponsor&quot;), which provides the prize.
                        </Clause>
                        <Clause number="1.2">
                            The Cup is administered by Aleatory (the &quot;Administrator&quot;),
                            which calculates Cup Totals, publishes results and pays the prize on the
                            Sponsor&apos;s behalf.
                        </Clause>
                        <Clause number="1.3">
                            Contact:{" "}
                            <a href="mailto:genuary27@aleatory.art" className={LINK_CLASS}>
                                genuary27@aleatory.art
                            </a>
                            .
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        2. Eligibility
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="2.1">
                            The Cup is open to individuals who are at least 18 years old, or the age
                            of majority in their place of residence if that is higher.
                        </Clause>
                        <Clause number="2.2">
                            Participants must reside in a jurisdiction where the Cup is lawful, be
                            clear of all government sanctions lists, including the U.S. OFAC
                            Specially Designated Nationals list, and reside outside comprehensively
                            sanctioned countries and regions.
                        </Clause>
                        <Clause number="2.3">
                            The following people are ineligible: owners and staff of the Sponsor and
                            the Administrator, members of the Genuary 2027 organizing committee and
                            jury, and members of their immediate households.
                        </Clause>
                        <Clause number="2.4">
                            Each participant is responsible for confirming that taking part is
                            lawful where they live.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        3. Promotion period
                    </h2>
                    <p className="text-muted-foreground">
                        The Cup covers transactions in Tezos blocks timestamped from 00:00:00 UTC on
                        January 1, 2027 through 23:59:59 UTC on January 31, 2027 (the
                        &quot;Promotion Period&quot;). Tezos block timestamps are the official
                        clock.
                    </p>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        4. How to qualify
                    </h2>
                    <p className="text-muted-foreground">
                        Every eligible wallet that makes a qualifying transaction during the
                        Promotion Period is counted automatically from public Tezos chain data. Each
                        wallet&apos;s running total appears on the Cup page at{" "}
                        <Link href="/genuary/cup" className={LINK_CLASS}>
                            aleatory.art/genuary/cup
                        </Link>
                        .
                    </p>
                </section>

                <section className="space-y-4">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        5. What counts
                    </h2>
                    <ol className="space-y-3 text-muted-foreground">
                        <Clause number="5.1">
                            A wallet&apos;s &quot;Cup Total&quot; is the sum of the amounts below,
                            paid by that wallet in qualifying transactions on Aleatory&apos;s smart
                            contracts during the Promotion Period.
                        </Clause>
                        <Clause number="5.2">
                            A &quot;Genuary Piece&quot; is a token minted from a generator entered
                            in Genuary 2027 under the Genuary 2027 Official Rules and the public tag
                            specification at{" "}
                            <Link href="/docs/genuary-tags" className={LINK_CLASS}>
                                aleatory.art/docs/genuary-tags
                            </Link>
                            .
                        </Clause>
                        <Clause number="5.3">
                            <p>Qualifying transactions and the amounts counted:</p>
                            <div
                                className="mt-3 overflow-x-auto rounded-xl border border-border bg-card-background"
                                tabIndex={0}
                                role="region"
                                aria-label="Qualifying transactions and amounts counted"
                            >
                                <table className="w-full text-left text-sm">
                                    <thead>
                                        <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                            <th scope="col" className="px-4 py-3">
                                                Transaction
                                            </th>
                                            <th scope="col" className="px-4 py-3">
                                                Amount counted
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border/70 text-muted-foreground">
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Minting a Genuary Piece
                                            </td>
                                            <td className="px-4 py-3">
                                                The mint price and render fee paid, plus network
                                                fees
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Buying a Genuary Piece on the Aleatory marketplace
                                            </td>
                                            <td className="px-4 py-3">
                                                The purchase price paid, plus network fees
                                            </td>
                                        </tr>
                                        <tr>
                                            <td className="px-4 py-3 font-medium text-foreground">
                                                Placing an offer on a Genuary Piece that its owner
                                                accepts
                                            </td>
                                            <td className="px-4 py-3">
                                                The offer amount, counted on acceptance, plus the
                                                network fees paid to place the offer
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                        </Clause>
                        <Clause number="5.4">
                            &quot;Network fees&quot; means the baker fee and storage burn the wallet
                            paid for that transaction.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        6. Qualifying conditions
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="6.1">
                            <p>
                                A transaction qualifies when it meets all of the following
                                conditions:
                            </p>
                            <ol className="mt-2 space-y-1.5 pl-4">
                                <li>
                                    (a) It is a mint, purchase or accepted offer on Aleatory&apos;s
                                    smart contracts, as listed in section 5.
                                </li>
                                <li>
                                    (b) The Genuary Piece comes from a generator created entirely by
                                    other artists.
                                </li>
                                <li>
                                    (c) The other party is an independent wallet. Wallets are
                                    linked, and treated as one participant, when they sent tez
                                    directly to each other during the Promotion Period or when the
                                    Administrator reasonably determines that they act together.
                                </li>
                                <li>
                                    (d) The Genuary Piece moves to a new owner. When a piece returns
                                    to its previous seller during the Promotion Period, both
                                    purchases are removed from Cup Totals.
                                </li>
                                <li>
                                    (e) The transaction completes on chain. An offer qualifies when
                                    its owner accepts it.
                                </li>
                            </ol>
                        </Clause>
                        <Clause number="6.2">
                            Cup Totals consist solely of the amounts listed in section 5.
                        </Clause>
                        <Clause number="6.3">
                            The Cup page lists every transaction removed from a Cup Total, with its
                            reason.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        7. Ranking and ties
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="7.1">
                            After the Promotion Period ends, the Administrator calculates every Cup
                            Total from finalized Tezos chain state, using UTC block timestamps (the
                            &quot;Final Count&quot;).
                        </Clause>
                        <Clause number="7.2">
                            The eligible wallet with the highest Cup Total in the Final Count wins
                            the Cup.
                        </Clause>
                        <Clause number="7.3">
                            When two or more eligible wallets have the same Cup Total, the wallet
                            that reached that total first, by block timestamp, ranks higher.
                        </Clause>
                        <Clause number="7.4">
                            The Final Count is published with every counted and removed transaction,
                            together with a script that anyone can run to reproduce it.
                        </Clause>
                        <Clause number="7.5">
                            The live leaderboard on the Cup page is a courtesy view that updates as
                            transactions are indexed. The Final Count is the official result.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">8. Prize</h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="8.1">
                            One prize of 400 tez (XTZ), paid to the winning wallet.
                        </Clause>
                        <Clause number="8.2">
                            The prize amount is fixed in tez. The value of tez changes over time.
                        </Clause>
                        <Clause number="8.3">
                            The Sponsor may substitute a prize of equal or greater value.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        9. Winner confirmation and payout
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="9.1">
                            The Administrator announces the winner on February 8, 2027, alongside
                            the Genuary 2027 grand prize, and sends the prize to the winning wallet
                            from Aleatory&apos;s wallet on that date, subject to section 9.2.
                        </Clause>
                        <Clause number="9.2">
                            Before payout, the Sponsor or Administrator may ask the winner to
                            confirm eligibility. The winner has 14 days from the request to confirm.
                            After 14 days without confirmation, or on a finding of ineligibility,
                            the prize passes to the next eligible wallet in the Final Count, under
                            the same process.
                        </Clause>
                        <Clause number="9.3">
                            The winner is responsible for any taxes on the prize.
                        </Clause>
                        <Clause number="9.4">
                            <strong className="font-semibold text-foreground">
                                Prize payouts require only the winning wallet address. Any request
                                to log in, connect a wallet, pay a fee or share a recovery phrase in
                                connection with the prize comes from an impostor.
                            </strong>
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        10. Disqualification
                    </h2>
                    <p className="text-muted-foreground">
                        The Administrator may remove transactions from a Cup Total, or disqualify a
                        wallet, for wash trading, coordinated buying between linked wallets, any
                        attempt to inflate a Cup Total, tampering with the Cup or the Aleatory
                        website, or any breach of these rules. Each removal and disqualification is
                        published on the Cup page with its reason.
                    </p>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        11. Changes and disputes
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="11.1">
                            If blockchain, network, indexer or website failures, or other events
                            beyond the Administrator&apos;s reasonable control, prevent the Cup from
                            running as planned, the Sponsor may modify, suspend or end the Cup and
                            award the prize from qualifying transactions recorded before the event,
                            with notice on this page.
                        </Clause>
                        <Clause number="11.2">
                            Any change to these rules is posted on this page with a new &quot;last
                            updated&quot; date.
                        </Clause>
                        <Clause number="11.3">
                            Questions about a Cup Total or the Final Count go to{" "}
                            <a href="mailto:genuary27@aleatory.art" className={LINK_CLASS}>
                                genuary27@aleatory.art
                            </a>
                            . The Administrator&apos;s decisions on counting, removals and
                            eligibility are final.
                        </Clause>
                    </ol>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        12. General terms
                    </h2>
                    <ol className="space-y-2.5 text-muted-foreground">
                        <Clause number="12.1">
                            The Cup winner is determined solely by Cup Totals in the Final Count.
                        </Clause>
                        <Clause number="12.2">
                            The Cup uses public blockchain data. Wallet addresses and Cup Totals are
                            published on the Cup page.
                        </Clause>
                        <Clause number="12.3">
                            Participants accept the risk of blockchain, network, wallet, indexer and
                            website failures, and of their own transaction errors.
                        </Clause>
                        <Clause number="12.4">
                            To the extent the law allows, participants release the Sponsor, the
                            Administrator and their owners and staff from liability arising from the
                            Cup or the prize.
                        </Clause>
                        <Clause number="12.5">
                            These rules are governed by the laws of the State of California.
                        </Clause>
                        <Clause number="12.6">
                            If any part of these rules is found invalid, the remaining parts stay in
                            effect. The English version of these rules controls.
                        </Clause>
                    </ol>
                </section>
            </article>

            <footer className="mt-10 flex flex-wrap gap-6 border-t border-border pt-6 text-sm font-medium">
                <Link
                    href="/genuary/cup"
                    className="text-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Collector&apos;s Cup
                </Link>
                <Link
                    href="/docs/genuary-cup"
                    className="text-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Counting method
                </Link>
                <Link
                    href="/genuary"
                    className="text-foreground underline underline-offset-4 hover:text-genuary"
                >
                    Genuary 2027
                </Link>
            </footer>
        </div>
    );
}
