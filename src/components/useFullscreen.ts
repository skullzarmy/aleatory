"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";

type FullscreenDocument = Document & {
    webkitFullscreenEnabled?: boolean;
    webkitFullscreenElement?: Element;
    webkitExitFullscreen?: () => Promise<void>;
};
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };

/**
 * Fullscreen for one element, with the prefixed calls Safari still needs.
 * `canFullscreen` is false until it is known, and stays false on an iPhone,
 * which has no fullscreen for anything but video.
 */
export function useFullscreen(ref: RefObject<HTMLElement | null>) {
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [canFullscreen, setCanFullscreen] = useState(false);

    useEffect(() => {
        const doc = document as FullscreenDocument;
        const el = ref.current as FullscreenElement | null;
        setCanFullscreen(
            Boolean(
                doc.fullscreenEnabled ||
                    doc.webkitFullscreenEnabled ||
                    el?.requestFullscreen ||
                    el?.webkitRequestFullscreen,
            ),
        );
    }, [ref]);

    useEffect(() => {
        const onFsChange = () => {
            const doc = document as FullscreenDocument;
            const current = doc.fullscreenElement ?? doc.webkitFullscreenElement;
            setIsFullscreen(Boolean(current) && current === ref.current);
        };
        document.addEventListener("fullscreenchange", onFsChange);
        document.addEventListener("webkitfullscreenchange", onFsChange);
        return () => {
            document.removeEventListener("fullscreenchange", onFsChange);
            document.removeEventListener("webkitfullscreenchange", onFsChange);
        };
    }, [ref]);

    const toggleFullscreen = useCallback(async () => {
        const doc = document as FullscreenDocument;
        const el = ref.current as FullscreenElement | null;
        const current = doc.fullscreenElement ?? doc.webkitFullscreenElement;
        try {
            if (!current) {
                if (el?.requestFullscreen) await el.requestFullscreen();
                else if (el?.webkitRequestFullscreen) await el.webkitRequestFullscreen();
            } else {
                if (doc.exitFullscreen) await doc.exitFullscreen();
                else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
            }
        } catch {
            // Ignored if refused by browser policy
        }
    }, [ref]);

    return { isFullscreen, canFullscreen, toggleFullscreen };
}
