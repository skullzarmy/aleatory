/**
 * Genuary 2027 participation & streak calculation, plus server-side resolution
 * of `.tez` and `hack.tez` names to Tezos wallet addresses.
 */
import { GENUARY, GENUARY_DAYS, getGenuaryClockState } from "./genuary";
import { type FrozenDrawResult, isTezosWalletAddress } from "./genuary-draw-core.mjs";

export interface ParticipationSummary {
    readonly address: string;
    readonly resolvedFrom?: string;
    /** Sorted unique Genuary days (1..31) the wallet entered. */
    readonly daysEntered: number[];
    readonly totalDays: number;
    readonly currentStreak: number;
    readonly longestStreak: number;
}

const TEZ_NAME_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+tez$/i;

export function isTezosDomainName(input: string): boolean {
    return TEZ_NAME_RE.test(input.trim());
}

/**
 * Computes days entered, current streak (ending today, or yesterday while today
 * is still open), and longest streak across the event's 31 UTC days. Pass the
 * event's window start so a rehearsal window reads its own days.
 */
export function computeParticipation(
    address: string,
    days: Iterable<number>,
    nowMs: number = Date.now(),
    resolvedFrom?: string,
    windowStartIso: string = GENUARY.startsAtIso,
): ParticipationSummary {
    const daySet = new Set<number>();
    for (const d of days) {
        if (Number.isInteger(d) && d >= 1 && d <= GENUARY_DAYS) {
            daySet.add(d);
        }
    }
    const daysEntered = [...daySet].sort((a, b) => a - b);

    // Longest consecutive run across all entered days.
    let longestStreak = 0;
    let run = 0;
    let prev = -1;
    for (const d of daysEntered) {
        if (d === prev + 1) {
            run++;
        } else {
            run = 1;
        }
        if (run > longestStreak) longestStreak = run;
        prev = d;
    }

    // Current streak: during January, ends on today if entered, otherwise yesterday
    // while today is still open. After January, ends on Day 31. Before January, 0.
    const clock = getGenuaryClockState(nowMs, windowStartIso);
    let currentStreak = 0;
    if (clock.phase === "live") {
        let cursor = daySet.has(clock.day) ? clock.day : clock.day - 1;
        while (cursor >= 1 && daySet.has(cursor)) {
            currentStreak++;
            cursor--;
        }
    } else if (clock.phase === "after") {
        let cursor = GENUARY_DAYS;
        while (cursor >= 1 && daySet.has(cursor)) {
            currentStreak++;
            cursor--;
        }
    }

    return {
        address,
        resolvedFrom,
        daysEntered,
        totalDays: daysEntered.length,
        currentStreak,
        longestStreak,
    };
}

/** Days a recorded draw lists this wallet among its entrants, emailed entries included. */
export function drawEntrantDays(
    address: string,
    results: Readonly<Record<number, FrozenDrawResult>>,
): number[] {
    return Object.values(results)
        .filter((r) => r.entrants?.some((e) => e.address === address))
        .map((r) => r.day);
}

export type TezosInputResolution =
    | { readonly ok: true; readonly address: string; readonly resolvedFrom?: string }
    | { readonly ok: false; readonly reason: "invalid" | "not-found" };

/**
 * Resolves a Tezos wallet address, `.tez` domain, or `*.hack.tez` subdomain
 * server-side via mainnet TzKT Domains API.
 */
export async function resolveTezosInput(rawInput: string): Promise<TezosInputResolution> {
    const trimmed = rawInput.trim();
    if (!trimmed) return { ok: false, reason: "invalid" };
    if (isTezosWalletAddress(trimmed)) {
        return { ok: true, address: trimmed };
    }
    if (!isTezosDomainName(trimmed)) {
        return { ok: false, reason: "invalid" };
    }

    const normalized = trimmed.toLowerCase();
    try {
        const res = await fetch(
            `https://api.tzkt.io/v1/domains?name=${encodeURIComponent(normalized)}&limit=1`,
            { signal: AbortSignal.timeout(5_000) },
        );
        if (!res.ok) return { ok: false, reason: "not-found" };
        const rows = (await res.json()) as Array<{
            address?: { address?: string } | null;
            owner?: { address?: string } | null;
        }>;
        const addr = rows[0]?.address?.address ?? rows[0]?.owner?.address ?? null;
        if (addr && isTezosWalletAddress(addr)) {
            return { ok: true, address: addr, resolvedFrom: normalized };
        }
    } catch {
        // Network error degrades to not-found rather than throwing.
    }
    return { ok: false, reason: "not-found" };
}
