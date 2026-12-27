import { STAMPS_TO_CLAIM } from "@/lib/genuary-stamps";
import { StampsNeeded } from "./StampsNeeded";

/** What the stamps are for and when to come back, the same wherever it is said. */
export function ClaimLine({
    opens,
    ended,
    claiming = false,
}: {
    /** The UTC date claiming opens, as `February 1`. */
    opens: string;
    ended: boolean;
    /** Cards can be claimed right now. */
    claiming?: boolean;
}) {
    const needed = <StampsNeeded stamps={STAMPS_TO_CLAIM} />;
    if (claiming) return <>Got {needed} stamps? Your free claim is open!</>;
    if (ended) return <>Got {needed} stamps? Your free claim opens soon.</>;
    return (
        <>
            Get {needed} stamps, then come back {opens} for your free claim!
        </>
    );
}
