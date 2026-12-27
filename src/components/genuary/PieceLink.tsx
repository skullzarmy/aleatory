import Link from "next/link";
import type { StoryPiece } from "@/lib/genuary-wrapped-read";
import { FOCUS } from "./style";

const LINK = `rounded font-semibold underline underline-offset-4 hover:opacity-80 ${FOCUS}`;

/** A piece by its name and its artists, each one a way to them. */
export function PieceLink({ piece }: { piece: StoryPiece }) {
    const { generator, tokenId, name, creators, artists, day } = piece;
    return (
        <>
            <Link
                href={
                    tokenId === null ? `/generator/${generator}` : `/piece/${generator}/${tokenId}`
                }
                className={LINK}
            >
                {name}
            </Link>
            {" by "}
            {artists.map((artist, i) => (
                <span key={creators[i]}>
                    {i > 0 && " and "}
                    <Link href={`/wallet/${creators[i]}`} className={LINK}>
                        {artist}
                    </Link>
                </span>
            ))}
            {`, Day ${day}`}
        </>
    );
}
