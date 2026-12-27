import type { ReactNode } from "react";
import { GenuaryNav } from "@/components/genuary/GenuaryNav";
import { isCupVisible, isRulesVisible, isWrappedOpen } from "@/lib/genuary-cup-visibility";

/** Every Genuary 2027 page shares one sub-navigation under the site header. */
export default function GenuaryLayout({ children }: { children: ReactNode }) {
    return (
        <>
            <GenuaryNav
                showCup={isCupVisible()}
                showRules={isRulesVisible()}
                showWrapped={isWrappedOpen()}
            />
            {children}
        </>
    );
}
