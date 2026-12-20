import { GENUARY } from "@/lib/genuary";

export function GenuaryTributeLines({
    tribute,
    day,
    textClassName = "text-sm text-muted-foreground",
}: {
    tribute: { readonly title: string; readonly note: string };
    day: number;
    textClassName?: string;
}) {
    return (
        <>
            <p className={`mt-2 ${textClassName}`}>
                {GENUARY.tribute.label}: {tribute.title}
            </p>
            <p className={`mt-1 ${textClassName}`}>
                {tribute.note} {GENUARY.tribute.eitherCounts.replace("{day}", String(day))}
            </p>
        </>
    );
}
