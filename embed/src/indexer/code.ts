/** The largest source this will unpack. gzip packs about a thousand to one. */
export const MAX_GENERATOR_BYTES = 5 * 1024 * 1024;

/**
 * Decodes contract storage code bytes into an HTML string. Throws on source that
 * is not what its encoding says, or that unpacks past `MAX_GENERATOR_BYTES`.
 */
export async function decodeCode(hex: string, encoding = "identity"): Promise<string> {
    const clean = hex.replace(/^0x/, "").trim();
    if (clean.length === 0) return "";
    if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
        throw new Error("Invalid hex string for code storage");
    }

    const bytes = new Uint8Array((clean.match(/.{2}/g) ?? []).map((b) => parseInt(b, 16)));
    if (encoding !== "gzip") {
        return new TextDecoder().decode(bytes);
    }

    if (typeof DecompressionStream === "undefined") {
        throw new Error("DecompressionStream is not supported in this environment");
    }

    const stream = new Blob([bytes as unknown as BlobPart])
        .stream()
        .pipeThrough(new DecompressionStream("gzip"));

    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let html = "";
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) return html + decoder.decode();
        size += value.byteLength;
        if (size > MAX_GENERATOR_BYTES) {
            await reader.cancel().catch(() => {});
            throw new Error(`Generator source unpacks past ${MAX_GENERATOR_BYTES} bytes`);
        }
        html += decoder.decode(value, { stream: true });
    }
}
