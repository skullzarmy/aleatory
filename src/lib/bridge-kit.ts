import { strToU8, zipSync } from "fflate";
import { KIT_SERVE, TEMPLATE_README } from "./templates.generated";
import type { BridgeTemplateId } from "./bridge-content";

export function slugifyPieceName(name: string): string {
    const slug = name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    return slug || "my-piece";
}

export function templateIdForKind(
    kindId: number,
    fallback: BridgeTemplateId = "vanilla",
): BridgeTemplateId {
    if (kindId === 3) return "p5";
    if (kindId === 2) return "svg";
    if (kindId === 1) return "vanilla";
    return fallback;
}

/**
 * Packs a Studio draft into a standalone starter-kit folder zip containing
 * `index.html`, `serve.mjs`, and the matching template `README.md`.
 */
export function buildPieceKitZip({
    name,
    html,
    templateId,
}: {
    name: string;
    html: string;
    templateId: BridgeTemplateId;
}): { filename: string; folder: string; bytes: Uint8Array } {
    const folder = slugifyPieceName(name);
    const readme = TEMPLATE_README[templateId] ?? TEMPLATE_README.vanilla;
    const bytes = zipSync({
        [`${folder}/index.html`]: strToU8(html),
        [`${folder}/serve.mjs`]: strToU8(KIT_SERVE),
        [`${folder}/README.md`]: strToU8(readme),
    });
    return { filename: `${folder}.zip`, folder, bytes };
}

export function downloadBytes(filename: string, bytes: Uint8Array, mime = "application/zip") {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
