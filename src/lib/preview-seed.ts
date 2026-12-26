/**
 * A stand-in seed for the preview, shaped like an operation hash. Not the
 * collector's seed, which is the hash of an operation that does not exist yet.
 */
export function randomPreviewSeed(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return (
        "oo" +
        Array.from(bytes)
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("")
            .slice(0, 49)
    );
}
