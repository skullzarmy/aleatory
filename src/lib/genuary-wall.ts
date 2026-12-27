/** How stills fill a wall, shared by the pages, the story and the picture. No server code. */

/** `most` of `items` in their order, spread evenly from the first to the last. */
export function spread<T>(items: readonly T[], most: number): T[] {
    if (items.length <= most) return [...items];
    if (most <= 1) return items.slice(0, most);
    return Array.from(
        { length: most },
        (_, i) => items[Math.round((i * (items.length - 1)) / (most - 1))],
    );
}

/**
 * Items in rows that fill a box of this width over height edge to edge, with
 * tiles as close to square as their number allows.
 */
export function wallRows<T>(items: readonly T[], aspect: number): T[][] {
    const n = items.length;
    if (n === 0) return [];
    const stretch = (rows: number) => Math.abs(Math.log((aspect * rows * rows) / n));
    let count = 1;
    for (let r = 2; r <= n; r++) if (stretch(r) < stretch(count)) count = r;
    return Array.from({ length: count }, (_, r) =>
        items.slice(Math.round((r * n) / count), Math.round(((r + 1) * n) / count)),
    );
}
