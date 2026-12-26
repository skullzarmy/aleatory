import { CUP_PRIZE } from "@/lib/genuary-cup-copy";

const GOLD =
    "bg-gradient-to-b from-[#fff3bf] via-[#f7d774] to-[#e0a526] bg-clip-text text-transparent forced-colors:text-[CanvasText]";

/** What the Collector's Cup is for, ahead of anything else it has to say. */
export function CupStakes({ large = false }: { large?: boolean }) {
    return (
        <p className="font-bold leading-none tracking-tight">
            <span className={`block pb-1 ${large ? "text-5xl sm:text-6xl" : "text-5xl"} ${GOLD}`}>
                {CUP_PRIZE}
            </span>{" "}
            <span
                className={`block text-balance leading-tight ${large ? "text-xl sm:text-2xl" : "text-lg"}`}
            >
                on the line. Winner takes all!
            </span>
        </p>
    );
}

/** The same prize across a whole page's width, with the time there is left to win it. */
export function CupPrize({ note, as: Tag = "p" }: { note: string | null; as?: "p" | "h4" }) {
    return (
        <Tag className="font-bold tracking-tight">
            <span className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span
                    className={`pb-1 text-[clamp(4rem,11vw,8rem)] leading-[0.9] tracking-[-0.04em] ${GOLD}`}
                >
                    {CUP_PRIZE}.
                </span>{" "}
                {note && (
                    <span className="rounded-full bg-[#ff6b47] px-4 py-1.5 text-lg leading-tight text-[#17181c] sm:text-xl">
                        {note}
                        <span className="sr-only">{note.endsWith("!") ? " " : ". "}</span>
                    </span>
                )}
            </span>
            <span className="mt-3 block text-balance text-2xl leading-tight sm:text-4xl">
                One winner. Biggest collector takes it all!
            </span>
        </Tag>
    );
}
