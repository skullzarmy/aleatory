import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { isCupVisible } from "@/lib/genuary-cup-visibility";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
    alternates: { canonical: "/genuary/cup/rules" },
    title: "Collector's Cup Rules · Genuary 2027",
    description:
        "Official rules for the Genuary 2027 Collector's Cup on Aleatory, a 400 tez prize sponsored by skllzarmy and FAFOlab.",
};

const RULES_AS_OF = "December 15, 2026";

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
                        Collector&apos;s Cup Rules
                    </h1>
                    <p className="mt-2 font-mono text-xs text-muted-foreground">
                        As of {RULES_AS_OF}
                    </p>
                    <p className="mt-4 text-muted-foreground">
                        The Collector&apos;s Cup is a 400 tez prize, sponsored by skllzarmy and
                        FAFOlab, for the collector who spends the most tez supporting Genuary 2027
                        art on Aleatory in January (UTC). It&apos;s separate from the Art on Tezos
                        prize pool and run entirely by Aleatory.
                    </p>
                </header>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        1. Prize, sponsor and who can take part
                    </h2>
                    <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                        <li>
                            <strong className="font-semibold text-foreground">Prize:</strong> 400
                            tez to the eligible wallet with the highest Cup total. It&apos;s
                            announced and paid on February 8, 2027, alongside the Genuary grand
                            prize, directly from Aleatory&apos;s administrative wallet.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Ties:</strong> the
                            wallet that reached the tied total first, by block time, wins.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Sponsor:</strong>{" "}
                            FAFOlab (skllzarmy).{" "}
                            <strong className="font-semibold text-foreground">
                                Administrator:
                            </strong>{" "}
                            Aleatory. Contact: genuary27@aleatory.art. Art on Tezos and Trilitech
                            don&apos;t sponsor the Cup and aren&apos;t responsible for it.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">
                                No entry needed:
                            </strong>{" "}
                            every eligible wallet is counted automatically from chain data.
                            Connecting to Aleatory isn&apos;t required.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Eligibility:</strong>{" "}
                            individuals 18 or older (or the age of majority where they live, if
                            higher), not on a sanctions list and not resident where the Cup is
                            prohibited, as in the main Genuary rules.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Not eligible:</strong>{" "}
                            FAFOlab and Aleatory owners and staff, Genuary committee and jury
                            members, and their immediate households.
                        </li>
                    </ul>
                </section>

                <section className="space-y-4">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        2. What counts
                    </h2>
                    <p className="text-muted-foreground">
                        A wallet&apos;s Cup total is the tez that left it in qualifying transactions
                        on Aleatory&apos;s contracts, in blocks timestamped from 2027-01-01 00:00:00
                        UTC up to 2027-02-01 00:00:00 UTC. A Genuary piece is a piece from a
                        generator that is a Genuary 2027 entry under the entry spec at{" "}
                        <Link
                            href="/docs/genuary-tags"
                            className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                        >
                            aleatory.art/docs/genuary-tags
                        </Link>
                        .
                    </p>

                    <div className="overflow-x-auto rounded-xl border border-border bg-card-background">
                        <table className="w-full text-left text-sm">
                            <thead>
                                <tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                                    <th scope="col" className="px-4 py-3">
                                        Transaction
                                    </th>
                                    <th scope="col" className="px-4 py-3">
                                        Counts toward the total
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/70 text-muted-foreground">
                                <tr>
                                    <td className="px-4 py-3 font-medium text-foreground">
                                        Minting a Genuary piece
                                    </td>
                                    <td className="px-4 py-3">
                                        Mint price and render fee paid, plus the transaction&apos;s
                                        network fees
                                    </td>
                                </tr>
                                <tr>
                                    <td className="px-4 py-3 font-medium text-foreground">
                                        Buying a Genuary piece on Aleatory&apos;s marketplace
                                    </td>
                                    <td className="px-4 py-3">
                                        Price paid, plus the transaction&apos;s network fees
                                    </td>
                                </tr>
                                <tr>
                                    <td className="px-4 py-3 font-medium text-foreground">
                                        An offer on a Genuary piece that the owner accepts
                                    </td>
                                    <td className="px-4 py-3">
                                        The offer amount, counted when accepted, plus the network
                                        fees of placing it
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <p className="text-muted-foreground">
                        Network fees are the baker fee and storage burn the wallet paid for that
                        transaction.
                    </p>

                    <div className="space-y-2">
                        <p className="font-semibold text-foreground">These don&apos;t count:</p>
                        <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                            <li>Purchases on other marketplaces.</li>
                            <li>Publishing fees, and any other fees you pay as a creator.</li>
                            <li>
                                Anything from a generator you created or co-created: minting it,
                                buying its pieces on the marketplace, or offers on them. The Cup is
                                for collecting other artists&apos; work, and this also keeps wash
                                trading out.
                            </li>
                            <li>
                                Buying from yourself or from a linked wallet. Wallets are linked if
                                they sent tez directly to each other during January, or if Aleatory
                                reasonably determines they act together.
                            </li>
                            <li>
                                A piece sold back to its previous seller during January. Neither
                                purchase counts.
                            </li>
                            <li>
                                Offers that are cancelled or expire, transfers, gifts, and failed
                                transactions.
                            </li>
                        </ul>
                    </div>

                    <p className="text-muted-foreground">
                        Every exclusion is listed on the Cup page with its reason.
                    </p>
                </section>

                <section className="space-y-3">
                    <h2 className="text-lg font-semibold text-foreground sm:text-xl">
                        3. Running total, final count, conduct and payout
                    </h2>
                    <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
                        <li>
                            <strong className="font-semibold text-foreground">
                                Running total:
                            </strong>{" "}
                            the Cup page at{" "}
                            <Link
                                href="/genuary/cup"
                                className="font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                            >
                                aleatory.art/genuary/cup
                            </Link>{" "}
                            shows a live leaderboard and each wallet&apos;s counted transactions, as
                            a courtesy. It can lag or contain errors and is not the official count.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Final count:</strong>{" "}
                            made after the month ends, from finalized Tezos chain state, using block
                            timestamps in UTC. It&apos;s published with every counted and excluded
                            transaction, so anyone can check it, and a script anyone can run
                            reproduces it.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Conduct:</strong>{" "}
                            Aleatory may exclude transactions or disqualify wallets for wash
                            trading, coordinated buying between linked wallets, or any attempt to
                            inflate a total. Each exclusion is published with its reason, and
                            Aleatory&apos;s decisions are final.
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Payout:</strong> sent
                            to the winning wallet on February 8, 2027. The Sponsor may ask the
                            winner to confirm eligibility first. A winner who doesn&apos;t respond
                            within 14 days forfeits the prize, and it passes to the next eligible
                            wallet in the final count. The winner is responsible for any taxes.{" "}
                            <strong className="font-semibold text-foreground">
                                Aleatory and FAFOlab will never ask you to log in, connect a wallet,
                                pay a fee or share a recovery phrase to receive a prize.
                            </strong>
                        </li>
                        <li>
                            <strong className="font-semibold text-foreground">Privacy:</strong> the
                            Cup reads only public chain data. Wallet addresses and totals are
                            published on the Cup page.
                        </li>
                    </ul>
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
                    Counting spec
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
