import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WalletTabs } from "@/components/account/WalletTabs";
import { ProfileCard } from "@/components/account/ProfileCard";
import { ProfileNudge } from "@/components/account/ProfileNudge";
import { CollabInvitations } from "@/components/account/CollabInvitations";
import { fetchWallet } from "@/lib/feed";
import { isAddress } from "@/lib/tzkt";
import { shortAddress } from "@/lib/utils";
import { resolveName, fetchProfile, avatarUrl, sourceFor } from "@/lib/identity";
import { ipfsImageUrl } from "@/utils/ipfs";
import { LiveRefresh } from "@/components/LiveRefresh";
import { LastGood } from "@/components/LastGood";
import { ReadFailed } from "@/components/ReadFailed";
import Link from "next/link";
import { BRAND } from "@/lib/config";
import { StampRow } from "@/components/genuary/StampRow";
import { fetchGenuaryEntries } from "@/lib/genuary-chain";
import { getGenuaryNow } from "@/lib/genuary-store";
import { computeParticipation } from "@/lib/genuary-streaks";

/**
 * Rendered per request. `revalidate` here made this a prerendered document, and
 * the refresh below re-fetched that same document rather than the chain.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
    params,
}: {
    params: Promise<{ address: string }>;
}): Promise<Metadata> {
    const { address } = await params;
    const [name, profile] = await Promise.all([
        resolveName(address).catch(() => null),
        fetchProfile(address).catch(() => null),
    ]);
    const title = profile?.name || name || shortAddress(address);
    const picture = avatarUrl(profile);
    const image = picture?.startsWith("ipfs://") ? ipfsImageUrl(picture) : picture;
    const description = profile?.bio || `${title}'s generators and pieces on ${BRAND.name}.`;

    return {
        title,
        description,
        alternates: { canonical: `/wallet/${address}` },
        twitter: {
            card: image ? "summary_large_image" : "summary",
            title,
            description,
            images: image ? [image] : undefined,
        },
        openGraph: {
            title,
            description,
            images: image ? [{ url: image }] : undefined,
        },
    };
}

type Tab = "created" | "collected";
type Query = { tab?: string; page?: string };

// Profile data is fetched from elsewhere (a hack.tez record, or an objkt profile as
// fallback); nothing about a person is stored here, so the page works for any address.
export default async function WalletPage({
    params,
    searchParams,
}: {
    params: Promise<{ address: string }>;
    searchParams: Promise<Query>;
}) {
    const { address } = await params;
    if (!isAddress(address)) notFound();

    const { tab: rawTab, page: rawPage } = await searchParams;
    let tab: Tab | undefined = rawTab === "created" || rawTab === "collected" ? rawTab : undefined;
    const page = Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1);

    const [wallet, name, profile, source, genuarySnap] = await Promise.all([
        fetchWallet(address, { tab: tab ?? "collected", page }).catch(() => null),
        resolveName(address).catch(() => null),
        fetchProfile(address).catch(() => null),
        sourceFor(address).catch(() => null),
        fetchGenuaryEntries().catch(() => ({ factories: [], entries: [], excluded: [] })),
    ]);
    if (!wallet) return <ReadFailed />;

    const genuaryDays = genuarySnap.entries
        .filter((e) => e.creators.includes(address))
        .map((e) => e.day);
    const genuaryParticipation =
        genuaryDays.length > 0
            ? computeParticipation(address, genuaryDays, getGenuaryNow().getTime())
            : null;

    let view = wallet;
    if (!tab) {
        tab = view.heldCount === 0 && view.madeCount > 0 ? "created" : "collected";
        if (tab === "created") {
            const created = await fetchWallet(address, { tab, page }).catch(() => null);
            if (!created) return <ReadFailed />;
            view = created;
        }
    }

    const href = (next: { tab?: Tab; page?: number }) => {
        const q = new URLSearchParams();
        const nextTab = next.tab ?? tab;
        const nextPage = next.page ?? page;
        if (nextTab !== "collected") q.set("tab", nextTab as string);
        if (nextPage > 1) q.set("page", String(nextPage));
        const s = q.toString();
        return s ? `/wallet/${address}?${s}` : `/wallet/${address}`;
    };

    return (
        <LastGood>
            <div className="mx-auto max-w-7xl px-4 py-8">
                <LiveRefresh seconds={60} />
                <ProfileCard address={address} name={name} profile={profile} source={source} />
                <ProfileNudge address={address} profile={profile} />
                <CollabInvitations address={address} invitations={view.invitations} />

                {genuaryParticipation && (
                    <section
                        aria-labelledby="wallet-genuary-heading"
                        className="mt-6 rounded-xl border border-genuary/40 bg-card-background p-5"
                    >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <h2
                                id="wallet-genuary-heading"
                                className="text-sm font-semibold uppercase tracking-wider text-genuary"
                            >
                                Genuary 2027
                            </h2>
                            <Link
                                href="/genuary"
                                className="text-xs font-medium text-foreground underline underline-offset-4 hover:text-genuary"
                            >
                                View event hub
                            </Link>
                        </div>
                        <StampRow
                            daysEntered={genuaryParticipation.daysEntered}
                            totalDays={genuaryParticipation.totalDays}
                            currentStreak={genuaryParticipation.currentStreak}
                            longestStreak={genuaryParticipation.longestStreak}
                        />
                    </section>
                )}

                {view.unconfigured ? (
                    <p className="mt-8 text-sm text-muted-foreground">
                        Nothing to show on this network yet.
                    </p>
                ) : (
                    <WalletTabs wallet={view} tab={tab} page={page} href={href} />
                )}
            </div>
        </LastGood>
    );
}
