/**
 * Client-only returning-visitor loader, dynamically imported by `HomeDoors`
 * after hydration so Bridge and IndexedDB draft code never lands in the `/`
 * initial JavaScript bundle.
 */
import { listDrafts } from "./draft";
import { loadBridgeProgress } from "./bridge-progress";
import { resolveReturningBranches } from "./home";
import type { ResolvedDoorBranches } from "./home-copy";

export async function loadReturningBranches(
    walletAddress: string | null,
): Promise<ResolvedDoorBranches> {
    const bridgeProgress = loadBridgeProgress();
    let latestDraft: { id: string; name: string } | null = null;
    try {
        const drafts = await listDrafts();
        if (drafts[0]) {
            latestDraft = { id: drafts[0].id, name: drafts[0].name };
        }
    } catch {
        // IndexedDB unavailable in private browsing or restricted mode.
    }
    return resolveReturningBranches({
        latestDraft,
        bridgeProgress,
        walletAddress,
    });
}
