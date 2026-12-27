import type { CSSProperties, ReactNode } from "react";
import { wallRows } from "@/lib/genuary-wall";
import type { StoryPiece } from "@/lib/genuary-wrapped-read";

/** Stills edge to edge, whatever their number, for a box of `aspect` width over height. */
export function StillWall({
    pieces,
    aspect,
    eager = false,
    className = "",
    tile = "",
    children,
}: {
    pieces: readonly Pick<StoryPiece, "key" | "imageUrl">[];
    aspect: number;
    /** Load every still at once, for a wall that is on screen now. */
    eager?: boolean;
    className?: string;
    /** Classes for each tile, which gets its place on the wall as `--i`. */
    tile?: string;
    /** Over the wall. */
    children?: ReactNode;
}) {
    let i = 0;
    return (
        <div className={`flex flex-col overflow-hidden ${className}`}>
            {wallRows(pieces, aspect).map((row) => (
                <div key={row[0].key} className="flex min-h-0 flex-1">
                    {row.map((piece) => (
                        <div
                            key={piece.key}
                            style={{ "--i": i++ } as CSSProperties}
                            className={`min-w-0 flex-1 overflow-hidden bg-[#22252b] ${tile}`}
                        >
                            {piece.imageUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={piece.imageUrl}
                                    alt=""
                                    loading={eager ? undefined : "lazy"}
                                    className="h-full w-full object-cover"
                                />
                            )}
                        </div>
                    ))}
                </div>
            ))}
            {children}
        </div>
    );
}
