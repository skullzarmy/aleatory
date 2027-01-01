/**
 * A day's heading, with its theme as the part that reads first and "Day 4" as
 * the small line above it. A day whose theme is not out yet is its own heading.
 */
export function DayThemeHeading({
    as: Heading,
    id,
    day,
    theme,
}: {
    as: "h1" | "h2";
    id?: string;
    day: number;
    theme?: string;
}) {
    return (
        <Heading id={id} className="text-foreground">
            {theme && (
                <span className="block font-mono text-sm font-semibold text-muted-foreground">
                    Day {day}
                    <span className="sr-only">: </span>
                </span>
            )}
            <span className="mt-1 block text-balance text-3xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
                {theme ?? `Day ${day}`}
            </span>
        </Heading>
    );
}
