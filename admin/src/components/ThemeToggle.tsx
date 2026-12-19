"use client";

import { useEffect, useState } from "react";

export function ThemeToggle() {
    const [theme, setTheme] = useState<"dark" | "light">("dark");

    useEffect(() => {
        try {
            const saved = localStorage.getItem("aleatory-admin-theme");
            const initial: "dark" | "light" =
                saved === "light" || saved === "dark"
                    ? saved
                    : window.matchMedia("(prefers-color-scheme: light)").matches
                      ? "light"
                      : "dark";
            setTheme(initial);
            document.documentElement.classList.toggle("light", initial === "light");
            document.documentElement.classList.toggle("dark", initial === "dark");
        } catch {
            // Storage unavailable.
        }
    }, []);

    function toggle() {
        const next: "dark" | "light" = theme === "dark" ? "light" : "dark";
        setTheme(next);
        document.documentElement.classList.toggle("light", next === "light");
        document.documentElement.classList.toggle("dark", next === "dark");
        try {
            localStorage.setItem("aleatory-admin-theme", next);
        } catch {
            // Storage unavailable.
        }
    }

    return (
        <button
            type="button"
            onClick={toggle}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="btn text-xs"
        >
            {theme === "dark" ? "Light" : "Dark"}
        </button>
    );
}
