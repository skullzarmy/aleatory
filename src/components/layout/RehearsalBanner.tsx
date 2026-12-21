import { getGenuaryRehearsalInfo } from "@/lib/genuary-store";

/**
 * The rehearsal notice, while a Genuary rehearsal window or clock is active:
 * on deploy previews, branch deploys and shadownet production. Mainnet
 * production runs the real event and never has one. The Genuary banner shows
 * it, so the site carries one bar above the header rather than two.
 */
export function getRehearsalNotice(): string | null {
    const info = getGenuaryRehearsalInfo();
    if (!info.active) return null;

    const parts: string[] = [];
    if (info.startDateIso) {
        parts.push(`Day 1 mapped to ${info.startDateIso.slice(0, 10)} UTC`);
    }
    if (info.fixedDateIso) {
        parts.push(`Clock pinned to ${info.fixedDateIso}`);
    }
    return `Genuary rehearsal active${parts.length > 0 ? ` (${parts.join(" · ")})` : ""}. Everything here is rehearsal data.`;
}
