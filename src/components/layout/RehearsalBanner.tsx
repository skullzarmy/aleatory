import { getGenuaryRehearsalInfo } from "@/lib/genuary-store";

/**
 * Shown on every page while a Genuary rehearsal window or clock is active:
 * on deploy previews, branch deploys and shadownet production. Mainnet
 * production runs the real event and never shows it.
 */
export function RehearsalBanner() {
    const info = getGenuaryRehearsalInfo();
    if (!info.active) return null;

    const parts: string[] = [];
    if (info.startDateIso) {
        parts.push(`Day 1 mapped to ${info.startDateIso.slice(0, 10)} UTC`);
    }
    if (info.fixedDateIso) {
        parts.push(`Clock pinned to ${info.fixedDateIso}`);
    }

    return (
        <aside
            aria-label="Rehearsal mode"
            className="w-full border-b border-amber-700/40 bg-amber-100 text-amber-950 dark:border-amber-400/40 dark:bg-amber-950 dark:text-amber-100"
        >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-center gap-x-2.5 gap-y-1 px-4 py-1.5 text-center text-xs font-medium leading-snug sm:text-sm">
                <span className="rounded bg-amber-900 px-1.5 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-amber-50 dark:bg-amber-300 dark:text-amber-950">
                    Rehearsal
                </span>
                <span>
                    Genuary rehearsal active
                    {parts.length > 0 ? ` (${parts.join(" · ")})` : ""}. Everything here is
                    rehearsal data.
                </span>
            </div>
        </aside>
    );
}
