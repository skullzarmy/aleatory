import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export { timeAgo, timeAgoShort } from "./time";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

/**
 * Yield to the browser event loop so the UI updates and long scripts do not
 * trigger unresponsive script warnings. Uses `scheduler.yield()` when
 * available, falling back to a macro-task timeout.
 */
export async function yieldToMain(): Promise<void> {
    const s = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
    if (typeof s?.yield === "function") {
        return s.yield();
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Mutez to a tez string, trimmed. 1500000 -> "1.5". Formatted from the integer,
 * so a large amount keeps every digit it arrived with.
 */
export function formatTez(mutez: number | string | bigint): string {
    let n: bigint;
    try {
        n = typeof mutez === "bigint" ? mutez : BigInt(Math.trunc(Number(mutez)));
    } catch {
        return "0";
    }
    const negative = n < 0n;
    if (negative) n = -n;
    const whole = n / 1_000_000n;
    const frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
    return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/**
 * Tez rounded half-up to a fixed number of decimals, for display only: 1123135
 * mutez reads "1.12". Stored values, ranking and published data keep mutez.
 */
export function formatTezFixed(mutez: number | string | bigint, decimals = 2): string {
    let n: bigint;
    try {
        n = typeof mutez === "bigint" ? mutez : BigInt(Math.trunc(Number(mutez)));
    } catch {
        return (0).toFixed(decimals);
    }
    const negative = n < 0n;
    if (negative) n = -n;
    const places = Math.max(0, Math.min(6, Math.trunc(decimals)));
    const step = 10n ** BigInt(6 - places);
    const rounded = (n + step / 2n) / step;
    const scale = 10n ** BigInt(places);
    const whole = rounded / scale;
    const frac = places > 0 ? `.${(rounded % scale).toString().padStart(places, "0")}` : "";
    return `${negative && rounded > 0n ? "-" : ""}${whole}${frac}`;
}

export function shortAddress(a: string, lead = 5, tail = 4): string {
    if (!a || a.length <= lead + tail + 1) return a;
    return `${a.slice(0, lead)}…${a.slice(-tail)}`;
}

export const MAX_TEZ = 1_000_000;

/**
 * A tez amount typed by a person, in mutez. Null for anything that is not a
 * positive amount within range, so free text cannot reach an operation as NaN
 * or zero.
 */
export function parseTez(input: string): bigint | null {
    const trimmed = input.trim();
    if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === "" || trimmed === ".") return null;
    const tez = Number(trimmed);
    if (!Number.isFinite(tez) || tez <= 0 || tez > MAX_TEZ) return null;
    // Through the decimal string, not a float, so 0.1 does not arrive as
    // 99999.99999999999.
    const [whole, frac = ""] = trimmed.split(".");
    const mutez = BigInt(whole || "0") * 1_000_000n + BigInt((frac + "000000").slice(0, 6));
    return mutez > 0n ? mutez : null;
}

/** An offer above this asks for a second look before it escrows real money. */
export const CONFIRM_ABOVE_MUTEZ = 100_000_000n;

/** A count with its noun: "1 piece", "2 pieces". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
