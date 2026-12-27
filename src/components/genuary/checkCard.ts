import type { CardNews } from "@/lib/genuary-stamp-progress";
import { rememberProgress } from "./useStampProgress";

const TRIES = 5;
/** Longer than the gap the server keeps between two checks from one address. */
const TURN_MS = 3_500;

/** Has the server read `wallet`'s newest stamps off the chain. Null when it could not. */
export async function checkCard(wallet: string): Promise<CardNews | null> {
    for (let i = 0; i < TRIES; i++) {
        const res = await fetch("/api/genuary/stamps", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ wallet }),
        }).catch(() => null);
        if (res?.status === 429) {
            await new Promise((resolve) => setTimeout(resolve, TURN_MS));
            continue;
        }
        const news = res?.ok ? ((await res.json().catch(() => null)) as CardNews | null) : null;
        if (news && !news.degraded) {
            return { ...news, progress: rememberProgress(wallet, news.progress) };
        }
        return news;
    }
    return null;
}
