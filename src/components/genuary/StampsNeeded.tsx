/** "7+", for a line about claiming. The site's font draws its plus the size of a dot, so another font draws this one. */
export function StampsNeeded({ stamps }: { stamps: number }) {
    return (
        <span className="whitespace-nowrap">
            {stamps}
            <span className="[font-family:system-ui,sans-serif]">+</span>
        </span>
    );
}
