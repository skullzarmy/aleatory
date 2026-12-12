"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { lineForPath } from "@/lib/lines";

/**
 * Mirrors the active route's transit line onto `body[data-line]` so CSS tokens
 * for the header stripe, primary buttons, and page washes follow navigation.
 */
export function LineSync() {
    const pathname = usePathname();

    useEffect(() => {
        const line = lineForPath(pathname);
        if (line) {
            document.body.dataset.line = line;
        } else {
            delete document.body.dataset.line;
        }
    }, [pathname]);

    return null;
}
