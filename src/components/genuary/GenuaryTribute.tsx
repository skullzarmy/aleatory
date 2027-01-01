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
