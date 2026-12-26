"use client";

import { useWallet } from "@/context/WalletContext";
import { stampCount } from "@/lib/genuary-stamp-progress";
import { StampArt } from "./StampArt";
import { countLine, STAMP_EARNED, STAMP_ON_ITS_WAY, StampLanding } from "./StampLanding";
import { useMadeStamp } from "./useMadeStamp";

/** The stamp a Genuary entry earns its artist, on the page that published it. */
export function StampMadeLine() {
    const { address } = useWallet();
    const made = useMadeStamp(address);
    const landed = made?.landed;
    let under: string | null = STAMP_ON_ITS_WAY;
    if (landed) {
        const { degraded, opens, progress } = landed.news;
        under = degraded ? null : countLine(stampCount(progress), opens);
    }
    return (
        <div role="status">
            {made && (
                <StampLanding
                    stamp={
                        landed ? (
                            <StampArt
                                kind="made"
                                day={landed.day}
                                seed={landed.generator}
                                className="w-full -rotate-6"
                            />
                        ) : null
                    }
                    day={null}
                    title={landed ? STAMP_EARNED : null}
                    under={under}
                    wallet={made.wallet}
                />
            )}
        </div>
    );
}
