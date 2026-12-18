/**
 * Heading for one prize group inside the `/genuary` prizes section, like
 * "Creator prizes · 3,000 XTZ". Creator prizes and the Collector's Cup share
 * it so both groups read at the same size under the section total.
 */
export function PrizeGroupHeading({
    id,
    label,
    amount,
}: {
    id?: string;
    label: string;
    amount?: string | null;
}) {
    return (
        <h3 id={id} className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {label}
            {amount && (
                <>
                    {" "}
                    <span aria-hidden="true" className="text-muted-foreground">
                        ·
                    </span>{" "}
                    <span className="text-genuary">{amount}</span>
                </>
            )}
        </h3>
    );
}
