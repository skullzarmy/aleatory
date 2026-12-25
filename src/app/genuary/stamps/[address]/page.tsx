import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClaimCard } from "@/components/genuary/ClaimCard";
import { CupAddressDisplay } from "@/components/genuary/CupAddressDisplay";
import { OwnPageLink } from "@/components/genuary/OwnPageLink";
import { StampClaim, StampGoals, StampLegend } from "@/components/genuary/StampGuide";
import { StampSheet } from "@/components/genuary/StampSheet";
import { LastGood } from "@/components/LastGood";
import { LiveRefresh } from "@/components/LiveRefresh";
import { ReadFailed } from "@/components/ReadFailed";
import { ShareButtons } from "@/components/ShareButtons";
import { BRAND, siteUrl } from "@/lib/config";
import { GENUARY_DAYS, getGenuaryClockState } from "@/lib/genuary";
import { writeCardRecord } from "@/lib/genuary-card-record";
import { claimState } from "@/lib/genuary-claim-desk";
import type { ClaimState } from "@/lib/genuary-claim-state";
import { STAMP_CARD_CONTRACT } from "@/lib/genuary-claims";
import { getCupWindowDates } from "@/lib/genuary-cup-visibility";
import { readStampCard } from "@/lib/genuary-stamp-card";
import { earnedStamps, stampGoals, STAMPS_TO_CLAIM } from "@/lib/genuary-stamps";
import { isTezosWalletAddress } from "@/lib/genuary-draw-core.mjs";
import { getGenuaryNow, getGenuaryWindowStartIso } from "@/lib/genuary-store";
import { resolveName } from "@/lib/identity";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";

export const dynamic = "force-dynamic";

type Params = Promise<{ address: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const { address } = await params;
    if (!isAddress(address)) return { title: "Stamp card not found" };
    const label = (await resolveName(address).catch(() => null)) ?? shortAddress(address);
    const title = `${label}'s Genuary 2027 stamp card`;
    const ended =
        getGenuaryClockState(getGenuaryNow().getTime(), getGenuaryWindowStartIso()).phase ===
        "after";
    const description = `${ended ? title : `${label} is filling a Genuary 2027 stamp card`} on ${BRAND.name}. Two stamps a day, 31 days.`;
    return {
        title,
        description,
        alternates: { canonical: `/genuary/stamps/${address}` },
        openGraph: {
            type: "website",
            title,
            description,
            url: `${siteUrl()}/genuary/stamps/${address}`,
        },
        twitter: { card: "summary_large_image", title, description },
    };
}

export default async function StampCardPage({ params }: { params: Params }) {
    const { address } = await params;
    if (!isAddress(address)) notFound();
    const windowStartIso = getGenuaryWindowStartIso();
    const clock = getGenuaryClockState(getGenuaryNow().getTime(), windowStartIso);
    const [name, read, claim] = await Promise.all([
        resolveName(address).catch(() => null),
        readStampCard(address).catch(() => null),
        // A contract can hold stamps, and has nobody to press for it.
        isTezosWalletAddress(address)
            ? claimState(address).catch((): ClaimState => ({ state: "none" }))
            : ({ state: "closed" } as const),
    ]);
    if (!read) return <ReadFailed />;
    const { card, degraded } = read;
    const label = name ?? shortAddress(address);

    const today = clock.phase === "live" ? clock.day : null;
    const ended = clock.phase === "after";
    const claimable =
        claim.state !== "closed" &&
        ("stamps" in claim || earnedStamps(card).length >= STAMPS_TO_CLAIM);
    const { startDate, windowEndDay } = getCupWindowDates(windowStartIso);

    const share = (
        <ShareButtons
            url={`${siteUrl()}/genuary/stamps/${address}`}
            text={`${label} has stamped ${card.stampedDays} of ${GENUARY_DAYS} days of Genuary on ${BRAND.name}${card.goldCount > 0 ? `, ${card.goldCount} of them gold` : ""}.`}
            hashtags={["#genuary", "#genuary2027"]}
        />
    );

    return (
        <LastGood>
            <LiveRefresh seconds={120} />
            <div className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:space-y-10 sm:py-12">
                <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                    <div className="min-w-0 space-y-3">
                        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-genuary">
                            Genuary 2027 · Stamp card
                        </p>
                        <h1 className="break-words text-2xl font-bold tracking-tight text-foreground sm:text-4xl">
                            {label}&apos;s stamp card
                        </h1>
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                            <CupAddressDisplay
                                address={address}
                                name={name}
                                linkTarget="wallet"
                                withAvatar
                            />
                            <OwnPageLink
                                shown={address}
                                path="/genuary/stamps"
                                own="Go to my card"
                                start="Start my card"
                            />
                        </div>
                    </div>
                    <p className="text-foreground">
                        <span className="font-mono text-5xl font-bold leading-none tabular-nums sm:text-6xl">
                            {card.stampedDays}
                        </span>{" "}
                        <span className="text-lg font-medium text-muted-foreground">
                            of {GENUARY_DAYS} days
                        </span>
                    </p>
                </header>

                {degraded && (
                    <p role="status" className="text-sm text-muted-foreground">
                        Tezos is running slow. New stamps will show up here soon.
                    </p>
                )}

                {claimable ? (
                    <ClaimCard
                        wallet={address}
                        name={label}
                        contract={STAMP_CARD_CONTRACT}
                        needed={STAMPS_TO_CLAIM}
                        record={writeCardRecord(card)}
                        claim={claim}
                        share={share}
                    />
                ) : (
                    <div className={today === null ? "" : "grid gap-4 lg:grid-cols-2"}>
                        <StampClaim card={card} name={label} opens={windowEndDay} ended={ended} />
                        {today !== null && (
                            <StampGoals
                                wallet={address}
                                name={label}
                                today={today}
                                goals={stampGoals(card, today)}
                            />
                        )}
                    </div>
                )}

                <section aria-label="The card" className="space-y-3">
                    {clock.phase === "before" && (
                        <p className="text-sm font-medium text-foreground">
                            First stamps drop {startDate} at 00:00 UTC.
                        </p>
                    )}
                    <StampSheet
                        card={card}
                        today={today}
                        ended={ended}
                        windowStartIso={windowStartIso}
                    />
                </section>

                {card.stampedDays > 0 && (
                    <section aria-labelledby="stamp-share-heading" className="max-w-xl space-y-3">
                        <h2
                            id="stamp-share-heading"
                            className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl"
                        >
                            Show it off
                        </h2>
                        {share}
                    </section>
                )}
                <StampLegend />
            </div>
        </LastGood>
    );
}
