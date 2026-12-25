import { STAMPS_TO_CLAIM } from "@/lib/genuary-stamps";

/** What the stamps are for and when to come back, the same wherever it is said. */
export function ClaimLine({
    opens,
    ended,
}: {
    /** The UTC date claiming opens, as `February 1`. */
    opens: string;
    ended: boolean;
}) {
    const needed = (
        <span className="whitespace-nowrap">
            {STAMPS_TO_CLAIM}
            {/* The site's own plus sign is too small to read, so this one is borrowed. */}
            <span className="[font-family:sans-serif]">+</span>
        </span>
    );
    return ended ? (
        <>Got {needed} stamps? Your free claim opens soon.</>
    ) : (
        <>
            Get {needed} stamps, then come back {opens} for your free claim!
        </>
    );
}
