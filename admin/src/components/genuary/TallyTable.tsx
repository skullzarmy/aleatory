"use client";

import { Fragment, useId, useState } from "react";
import type { Standing, TallyCell, TallyJuror, TallyLine, TallyView } from "@/lib/genuary-tally";

const STANDING: Record<NonNullable<Standing>, string> = {
    winner: "Winner",
    leading: "Leading",
    tied: "Tied",
};

/*
 * On a phone each piece takes a line of its own with the jurors' picks under it.
 * The roles are spelled out because a table laid out as blocks can lose them.
 */
const ROW = "flex flex-wrap gap-x-3 gap-y-2 px-2 py-3 sm:table-row sm:p-0";
const CELL = "min-w-0 flex-1 basis-0 sm:px-3 sm:py-2";

/** Each piece with where every juror placed it, and its points. */
export function TallyTable({
    label,
    view,
    coverOf,
}: {
    label: string;
    view: TallyView;
    coverOf: (address: string) => string | undefined;
}) {
    const [open, setOpen] = useState(false);
    const rest = useId();
    const { jurors, offJury, scored, unscored } = view;
    const some = scored.length > 0;
    if (!some && unscored.length === 0) {
        return <p className="text-sm text-dim">{label} has no pieces yet.</p>;
    }
    const line = (l: TallyLine) => (
        <Line key={l.address} line={l} jurors={jurors} cover={coverOf(l.address)} />
    );

    return (
        <div className="space-y-3">
            <table role="table" className="block w-full text-left text-sm sm:table">
                <caption className="sr-only">{label}: where each juror placed each piece</caption>
                <thead
                    role="rowgroup"
                    className="sticky top-0 z-10 block bg-sunk sm:static sm:table-header-group sm:bg-transparent"
                >
                    <tr role="row" className={`${ROW} border-b border-line`}>
                        <th
                            role="columnheader"
                            scope="col"
                            className="label sr-only sm:not-sr-only sm:px-3 sm:py-2 sm:align-bottom"
                        >
                            Piece
                        </th>
                        {jurors.map((j) => (
                            <th
                                key={j.address}
                                role="columnheader"
                                scope="col"
                                className={`${CELL} align-bottom`}
                            >
                                <JurorHead juror={j} />
                            </th>
                        ))}
                        <th role="columnheader" scope="col" className={`${CELL} align-bottom`}>
                            <span className="font-semibold text-fg">Total</span>
                        </th>
                    </tr>
                </thead>
                <tbody role="rowgroup" className="block sm:table-row-group">
                    {scored.map(line)}
                </tbody>
                {unscored.length > 0 && (
                    <tbody
                        id={rest}
                        role="rowgroup"
                        hidden={!open}
                        className={open ? "block sm:table-row-group" : "hidden"}
                    >
                        {unscored.map(line)}
                    </tbody>
                )}
            </table>
            {unscored.length > 0 && (
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={rest}
                    onClick={() => setOpen(!open)}
                    className="btn"
                >
                    {open
                        ? `Hide the ${unscored.length} with no points`
                        : `Show ${unscored.length} ${some ? "more " : ""}with no points`}
                </button>
            )}
            {offJury.map((name) => (
                <p key={name} className="break-words text-sm text-fg">
                    <span className="font-semibold">{name}:</span>{" "}
                    <span className="text-warn">Off the jury, not counted</span>
                </p>
            ))}
        </div>
    );
}

function JurorHead({ juror: { name, status } }: { juror: TallyJuror }) {
    return (
        <>
            <span className="break-words font-semibold text-fg [overflow-wrap:anywhere]">
                {/* A long name breaks where its words do: Unknown, Collector. */}
                {name.split(/(?<=[a-z])(?=[A-Z][a-z])/).map((word, i) => (
                    <Fragment key={word}>
                        {i > 0 && <wbr />}
                        {word}
                    </Fragment>
                ))}
                {status === "counted" && (
                    <>
                        <span aria-hidden className="whitespace-nowrap text-ok">
                            {" "}
                            ✓
                        </span>
                        <span className="sr-only">, vote signed</span>
                    </>
                )}
            </span>
            {status === "missing" && (
                <span className="block text-xs font-normal text-dim">Not voted</span>
            )}
            {status === "unverified" && (
                <span className="block text-xs font-normal text-bad">
                    Signature didn&apos;t check out, not counted
                </span>
            )}
        </>
    );
}

function Line({
    line: { name, cells, total, why, standing, moreFirsts },
    jurors,
    cover,
}: {
    line: TallyLine;
    jurors: readonly TallyJuror[];
    cover: string | undefined;
}) {
    const first = standing === "winner" || standing === "leading";
    return (
        <tr
            role="row"
            className={`${ROW} border-b border-line/60 ${
                first ? "bg-warn/10 outline outline-2 -outline-offset-2 outline-warn" : ""
            }`}
        >
            <th role="rowheader" scope="row" className="basis-full sm:px-3 sm:py-2">
                <div className="flex items-center gap-3">
                    <Cover src={cover} />
                    <div className="min-w-0">
                        <span className="break-words font-semibold text-fg">{name}</span>
                        {standing && (
                            <span className="block text-sm font-semibold text-warn">
                                {STANDING[standing]}
                                {moreFirsts && (
                                    <span className="font-normal text-fg"> · More 1st picks</span>
                                )}
                            </span>
                        )}
                    </div>
                </div>
            </th>
            {cells.map((cell, i) => (
                <td key={jurors[i].address} role="cell" className={CELL}>
                    <Given cell={cell} />
                </td>
            ))}
            <td role="cell" className={CELL}>
                <span className="text-[1rem] font-bold tabular-nums text-fg">{total}</span>
                {why && <span className="block text-xs text-dim">{why}</span>}
            </td>
        </tr>
    );
}

/** Gold, silver and bronze, each clear of its dark lettering in either theme. */
const BADGE = {
    "1st": "bg-[#f5c542]",
    "2nd": "bg-[#cdd4dc]",
    "3rd": "bg-[#dc9a62]",
};

function Given({ cell }: { cell: TallyCell }) {
    if (cell === null) return null;
    if (cell === "sat-out") return <span className="text-dim">Sat out</span>;
    return (
        <span
            className={`inline-block rounded-full px-3 py-1 text-sm font-bold text-[#14161a] ${BADGE[cell]}`}
        >
            {cell}
        </span>
    );
}

/** A piece's cover, or an empty tile while there is none. */
function Cover({ src }: { src: string | undefined }) {
    const box = "h-14 w-14 shrink-0 rounded border border-line/60 bg-base";
    if (!src) return <span aria-hidden className={box} />;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" loading="lazy" className={`${box} object-cover`} />;
}
