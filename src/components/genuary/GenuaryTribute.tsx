import { GENUARY } from "@/lib/genuary";

function fill(template: string, values: Readonly<Record<string, string>>): string {
    return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** "In memory of Piero". */
export function inMemoryLabel(name: string): string {
    return fill(GENUARY.tribute.inMemory, { name });
}

/** "Also welcome: No AI could do this". */
export function alsoAcceptedLabel(title: string): string {
    return fill(GENUARY.tribute.alsoAccepted, { title });
}

/** Vermilion pill naming whose memory a day's theme honors. */
export function GenuaryInMemoryBadge({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
    return (
        <span
            className={`inline-flex items-center rounded-full border border-genuary/60 bg-genuary-soft font-mono font-semibold uppercase tracking-wider text-genuary-soft-foreground ${
                size === "sm" ? "px-2 py-0.5 text-[10px]" : "px-3 py-1 text-xs"
            }`}
        >
            {inMemoryLabel(name)}
        </span>
    );
}
