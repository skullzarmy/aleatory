import { StampArt } from "./StampArt";

/** The three stamps there are, in the order the game's one line names them. */
export function StampTrio() {
    return (
        <div aria-hidden className="flex items-center justify-center py-4 sm:py-6">
            <StampArt kind="made" day={1} seed="sample-made-7" tilt={10} className="w-[30%]" />
            <StampArt
                kind="collected"
                day={6}
                seed="sample-collected-19"
                className="-ml-[3%] w-[33%] -rotate-6"
            />
            <StampArt
                kind="collected"
                day={7}
                seed="sample-collected-12"
                gold
                className="-ml-[5%] w-[44%] rotate-6"
            />
        </div>
    );
}
