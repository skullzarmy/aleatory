"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Play } from "lucide-react";
import type { WrappedStory } from "@/lib/genuary-wrapped-read";
import { ALBUM_BUTTON } from "./album";
import { ByViewer } from "./ByViewer";
import { StillWall } from "./StillWall";

/** Runs artwork, so it and everything it needs wait for the press. */
const WrappedShow = dynamic(() => import("./WrappedShow").then((m) => m.WrappedShow), {
    ssr: false,
    loading: () => (
        <div
            role="status"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black text-sm text-white"
        >
            Loading
        </div>
    ),
});

/** The first screen of the story, on the page: whose month it is, over the art in it, and Play. */
export function WrappedOpening({ story }: { story: WrappedStory }) {
    const [playing, setPlaying] = useState(false);
    const button = useRef<HTMLButtonElement>(null);
    const { wallet, label, wall } = story;
    return (
        <div className="relative flex min-h-[32rem] items-end overflow-hidden rounded-3xl border border-white/20 bg-black text-white sm:min-h-[36rem]">
            <div aria-hidden className="absolute inset-0">
                <StillWall
                    pieces={wall}
                    aspect={0.7}
                    className="wrapped-drift h-full w-full sm:hidden"
                />
                <StillWall
                    pieces={wall}
                    aspect={2}
                    className="wrapped-drift hidden h-full w-full sm:flex"
                />
            </div>
            <div className="relative w-full space-y-5 bg-[linear-gradient(to_top,#000,rgb(0_0_0/0.78)_calc(100%-7rem),transparent)] px-5 pb-7 pt-36 sm:px-10 sm:pb-10">
                <h1 className="max-w-[16ch] text-balance break-words text-5xl font-bold leading-[0.95] tracking-[-0.035em] sm:text-7xl lg:text-8xl">
                    <ByViewer
                        wallet={wallet}
                        own="Your Genuary 2027"
                        others={`${label}'s Genuary 2027`}
                    />
                </h1>
                <p className="text-lg font-semibold sm:text-2xl">
                    31 days of art.{" "}
                    <ByViewer wallet={wallet} own="This is yours." others="This is theirs." />
                </p>
                <button
                    ref={button}
                    type="button"
                    onClick={() => setPlaying(true)}
                    className={`${ALBUM_BUTTON} gap-2`}
                >
                    <Play className="h-5 w-5 fill-current" aria-hidden />
                    Play
                </button>
            </div>
            {playing && (
                <WrappedShow story={story} opener={button} onClose={() => setPlaying(false)} />
            )}
        </div>
    );
}
