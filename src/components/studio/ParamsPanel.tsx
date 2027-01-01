"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { detectParams, withParams } from "@/lib/detect";
import {
    formatParamValue,
    MAX_PARAMS,
    newParam,
    type ParamSpec,
    type ParamType,
    type ParamValue,
    type ParamValues,
    resolveParam,
    resolveParams,
    validateSchema,
} from "@/lib/params";

/**
 * Two components:
 *
 *   <ParamsDeclaration>  the artist declares up to five named inputs
 *   <ParamsTuner>        anyone turns them
 *
 * The tuner reads no template, no kind and no code: a schema fetched from
 * contract storage is enough for it to render the right controls. It is the
 * reference implementation of the mint UI another platform builds without our
 * source (docs/params.md), and our own mint form is the same component.
 *
 * <ParamsPanel> is the studio's view of the pair, so an artist sees the control
 * a collector will get at the moment they declare it.
 */

const field =
    "w-full rounded border border-border bg-background px-2 py-1 font-mono text-xs outline-none focus:border-alea-600";
const tinyLabel = "mb-1 block text-[10px] uppercase tracking-wide text-muted-foreground";

const TYPES: { id: ParamType; label: string }[] = [
    { id: "number", label: "number" },
    { id: "int", label: "whole number" },
    { id: "bool", label: "on / off" },
    { id: "color", label: "colour" },
    { id: "select", label: "choice" },
];

export interface ParamRows {
    rows: ParamSpec[];
    /** Empty when the rows are what the document says. Gates publishing. */
    errors: string[];
    change: (rows: ParamSpec[]) => void;
    settle: () => void;
}

/**
 * The declaration while it is being typed. Reading a document drops any
 * parameter that does not validate, so a field cleared on the way to its next
 * value stays here, and the document is written only when the whole set is
 * valid.
 */
export function useParamRows(
    specs: ParamSpec[],
    onSpecsChange: (specs: ParamSpec[]) => void,
): ParamRows {
    const declared = JSON.stringify(specs);
    const [rows, setRows] = useState(specs);
    const [seen, setSeen] = useState(declared);
    const errors = validateSchema(rows);

    // The declaration changed in the document. Either these rows wrote it, and
    // they stay as typed, or the artist edited the code, and the code wins.
    if (declared !== seen) {
        setSeen(declared);
        const written = JSON.stringify(detectParams(withParams("", rows))?.params ?? []);
        if (errors.length > 0 || written !== declared) setRows(specs);
    }

    return {
        rows,
        errors,
        change: (next) => {
            setRows(next);
            if (validateSchema(next).length === 0) onSpecsChange(next);
        },
        // Leaving a field shows what the document reads back: a default on its
        // step, a label without the trailing space.
        settle: () => {
            if (errors.length === 0) setRows(specs);
        },
    };
}

export function ParamsPanel({
    specs,
    declaration,
    values,
    onValuesChange,
}: {
    /** What the document declares, which is what a collector gets. */
    specs: ParamSpec[];
    declaration: ParamRows;
    values: ParamValues;
    onValuesChange: (values: ParamValues) => void;
}) {
    return (
        <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
            <div>
                <h2 className="text-sm font-medium">What a collector may change</h2>
                <p className="mb-4 mt-1 text-xs text-muted-foreground">
                    Up to {MAX_PARAMS}. Names can&apos;t be changed after you publish.
                </p>
                <ParamsDeclaration {...declaration} />
            </div>

            <div className="lg:border-l lg:border-border lg:pl-6">
                <h2 className="text-sm font-medium">Preview</h2>
                <p className="mb-4 mt-1 text-xs text-muted-foreground">
                    {specs.length === 0
                        ? "Add a parameter and its control shows up here."
                        : "What a collector sees when they mint."}
                </p>
                <ParamsTuner specs={specs} values={values} onChange={onValuesChange} />
            </div>
        </div>
    );
}

export function ParamsDeclaration({ rows, errors, change, settle }: ParamRows) {
    const rowErrors = rows.map((spec) => validateSchema([spec]));
    const setErrors = errors.filter((e) => !rowErrors.flat().includes(e));

    const update = (index: number, patch: Partial<ParamSpec>) => {
        const next = rows.map((spec, i) => (i === index ? { ...spec, ...patch } : spec));
        // A type change carries its own shape, or the row keeps a min/max that
        // means nothing and a default of the wrong kind.
        if (patch.type) {
            const spec = next[index];
            if (patch.type === "number")
                Object.assign(spec, {
                    min: 0,
                    max: 1,
                    step: 0.01,
                    default: 0.5,
                    options: undefined,
                });
            if (patch.type === "int")
                Object.assign(spec, { min: 0, max: 100, step: 1, default: 50, options: undefined });
            if (patch.type === "bool")
                Object.assign(spec, {
                    min: undefined,
                    max: undefined,
                    step: undefined,
                    default: false,
                    options: undefined,
                });
            if (patch.type === "color")
                Object.assign(spec, {
                    min: undefined,
                    max: undefined,
                    step: undefined,
                    default: "#888888",
                    options: undefined,
                });
            if (patch.type === "select")
                Object.assign(spec, {
                    min: undefined,
                    max: undefined,
                    step: undefined,
                    options: ["one", "two"],
                    default: "one",
                });
        }
        change(next);
    };

    return (
        <div className="space-y-3">
            {rows.length === 0 && (
                <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
                    No parameters yet. Plenty of pieces don&apos;t need any.
                </p>
            )}

            {rows.map((spec, index) => (
                <div
                    key={index}
                    role="group"
                    aria-label={spec.label || spec.id || `Parameter ${index + 1}`}
                    aria-describedby={`param-${index}-errors`}
                    onBlur={settle}
                    className="space-y-3 rounded-lg border border-border p-3"
                >
                    <div className="flex flex-wrap items-end gap-2">
                        <label className="min-w-0 flex-[1_1_130px]">
                            <span className={tinyLabel}>Name in code</span>
                            <input
                                value={spec.id}
                                onChange={(e) => update(index, { id: e.target.value.trim() })}
                                spellCheck={false}
                                className={field}
                            />
                        </label>
                        <label className="min-w-0 flex-[1_1_130px]">
                            <span className={tinyLabel}>Label</span>
                            <input
                                value={spec.label}
                                onChange={(e) => update(index, { label: e.target.value })}
                                className={field}
                            />
                        </label>
                        <label className="min-w-0 flex-[0_1_130px]">
                            <span className={tinyLabel}>Type</span>
                            <select
                                value={spec.type}
                                onChange={(e) =>
                                    update(index, { type: e.target.value as ParamType })
                                }
                                className={field}
                            >
                                {TYPES.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.label}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <button
                            type="button"
                            aria-label={`Remove ${spec.label || spec.id || `parameter ${index + 1}`}`}
                            onClick={() => change(rows.filter((_, i) => i !== index))}
                            className="rounded border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                            <X size={12} aria-hidden />
                        </button>
                    </div>

                    <div className="flex flex-wrap items-end gap-2">
                        {(spec.type === "number" || spec.type === "int") && (
                            <>
                                <label className="min-w-0 flex-[1_1_80px]">
                                    <span className={tinyLabel}>Min</span>
                                    <NumberInput
                                        value={spec.min ?? 0}
                                        onChange={(min) => update(index, { min })}
                                    />
                                </label>
                                <label className="min-w-0 flex-[1_1_80px]">
                                    <span className={tinyLabel}>Max</span>
                                    <NumberInput
                                        value={spec.max ?? 1}
                                        onChange={(max) => update(index, { max })}
                                    />
                                </label>
                                <label className="min-w-0 flex-[1_1_80px]">
                                    <span className={tinyLabel}>Step</span>
                                    <NumberInput
                                        value={spec.step ?? (spec.type === "int" ? 1 : 0.01)}
                                        onChange={(step) => update(index, { step })}
                                    />
                                </label>
                            </>
                        )}

                        {spec.type === "select" && (
                            <label className="min-w-0 flex-[1_1_220px]">
                                <span className={tinyLabel}>Options, comma separated</span>
                                <OptionsInput
                                    options={spec.options ?? []}
                                    onChange={(options) => {
                                        const stillValid =
                                            typeof spec.default === "string" &&
                                            options.includes(spec.default);
                                        update(index, {
                                            options,
                                            default: stillValid ? spec.default : (options[0] ?? ""),
                                        });
                                    }}
                                />
                            </label>
                        )}

                        <label className="min-w-0 flex-[1_1_110px]">
                            <span className={tinyLabel}>Default</span>
                            <DefaultInput
                                spec={spec}
                                onChange={(value) => update(index, { default: value })}
                            />
                        </label>

                        <label className="min-w-0 flex-[2_1_180px]">
                            <span className={tinyLabel}>Hint, optional</span>
                            <input
                                value={spec.hint ?? ""}
                                onChange={(e) =>
                                    update(index, { hint: e.target.value || undefined })
                                }
                                placeholder="One line, shown under the control"
                                className={field}
                            />
                        </label>
                    </div>

                    <div id={`param-${index}-errors`} aria-live="polite">
                        <ErrorList errors={rowErrors[index]} />
                    </div>
                    {rowErrors[index].length === 0 && (
                        <code className="block truncate font-mono text-[11px] text-muted-foreground">
                            {`$alea.param("${spec.id}", ${JSON.stringify(spec.default)})`}
                        </code>
                    )}
                </div>
            ))}

            <div className="flex flex-wrap items-center gap-3">
                <button
                    type="button"
                    disabled={rows.length >= MAX_PARAMS}
                    onClick={() => change([...rows, newParam(rows)])}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent disabled:opacity-50"
                >
                    <Plus size={13} aria-hidden /> Add parameter
                </button>
                <span className="text-xs text-muted-foreground">
                    {rows.length} of {MAX_PARAMS}
                </span>
            </div>

            <div aria-live="polite">
                <ErrorList errors={setErrors} />
            </div>
        </div>
    );
}

/** Focusable, so a refused publish can land on what to fix. */
function ErrorList({ errors }: { errors: string[] }) {
    if (errors.length === 0) return null;
    return (
        <ul
            data-param-errors
            tabIndex={-1}
            className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2"
        >
            {errors.map((e) => (
                <li key={e} className="text-xs leading-relaxed">
                    {e}
                </li>
            ))}
        </ul>
    );
}

/** An empty field is NaN, which `validateSchema` names and the document never sees. */
function NumberInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
    const empty = !Number.isFinite(value);
    return (
        <input
            type="number"
            value={empty ? "" : value}
            onChange={(e) => onChange(e.target.valueAsNumber)}
            aria-invalid={empty}
            className={field}
        />
    );
}

/** Keeps the text as typed until the artist leaves, so a comma or a space survives. */
function OptionsInput({
    options,
    onChange,
}: {
    options: string[];
    onChange: (options: string[]) => void;
}) {
    const [text, setText] = useState<string | null>(null);
    return (
        <input
            value={text ?? options.join(", ")}
            onChange={(e) => {
                setText(e.target.value);
                onChange(
                    e.target.value
                        .split(",")
                        .map((o) => o.trim())
                        .filter(Boolean),
                );
            }}
            onBlur={() => setText(null)}
            className={field}
        />
    );
}

function DefaultInput({
    spec,
    onChange,
}: {
    spec: ParamSpec;
    onChange: (value: ParamValue) => void;
}) {
    if (spec.type === "bool") {
        return (
            <select
                value={String(spec.default === true)}
                onChange={(e) => onChange(e.target.value === "true")}
                className={field}
            >
                <option value="false">off</option>
                <option value="true">on</option>
            </select>
        );
    }
    if (spec.type === "select") {
        return (
            <select
                value={String(spec.default)}
                onChange={(e) => onChange(e.target.value)}
                className={field}
            >
                {(spec.options ?? []).map((o) => (
                    <option key={o} value={o}>
                        {o}
                    </option>
                ))}
            </select>
        );
    }
    if (spec.type === "color") {
        return (
            <input
                type="color"
                value={String(spec.default)}
                onChange={(e) => onChange(e.target.value)}
                className="h-[1.9rem] w-full rounded border border-border bg-background p-0"
            />
        );
    }
    return <NumberInput value={Number(spec.default)} onChange={onChange} />;
}

/**
 * Controls generated from a declaration alone. Every value that leaves here has
 * been through `resolveParam`, so what a control emits is what the piece
 * receives and what gets written to the token.
 */
export function ParamsTuner({
    specs,
    values,
    onChange,
    disabled = false,
}: {
    specs: ParamSpec[];
    values: ParamValues;
    onChange: (values: ParamValues) => void;
    /** Read-only rendering, for showing what a minted piece was set to. */
    disabled?: boolean;
}) {
    if (specs.length === 0) return null;
    const resolved = resolveParams(specs, values);
    const set = (spec: ParamSpec, raw: unknown) => {
        if (disabled) return;
        onChange({ ...resolved, [spec.id]: resolveParam(spec, raw) });
    };

    return (
        <div className="space-y-4">
            {specs.map((spec) => {
                const value = resolved[spec.id];
                return (
                    <div key={spec.id}>
                        <div className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 truncate text-sm">{spec.label}</span>
                            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                                {formatParamValue(spec, value)}
                            </span>
                        </div>

                        {(spec.type === "number" || spec.type === "int") && (
                            <input
                                type="range"
                                min={spec.min ?? 0}
                                max={spec.max ?? 1}
                                step={spec.step ?? (spec.type === "int" ? 1 : 0.01)}
                                value={Number(value)}
                                aria-label={spec.label}
                                disabled={disabled}
                                onChange={(e) => set(spec, Number(e.target.value))}
                                className="mt-1 w-full accent-alea-600"
                            />
                        )}
                        {spec.type === "bool" && (
                            <select
                                value={String(value === true)}
                                aria-label={spec.label}
                                disabled={disabled}
                                onChange={(e) => set(spec, e.target.value)}
                                className={`mt-1 ${field}`}
                            >
                                <option value="false">off</option>
                                <option value="true">on</option>
                            </select>
                        )}
                        {spec.type === "select" && (
                            <select
                                value={String(value)}
                                aria-label={spec.label}
                                disabled={disabled}
                                onChange={(e) => set(spec, e.target.value)}
                                className={`mt-1 ${field}`}
                            >
                                {(spec.options ?? []).map((o) => (
                                    <option key={o} value={o}>
                                        {o}
                                    </option>
                                ))}
                            </select>
                        )}
                        {spec.type === "color" && (
                            <input
                                type="color"
                                value={String(value)}
                                aria-label={spec.label}
                                disabled={disabled}
                                onChange={(e) => set(spec, e.target.value)}
                                className="mt-1 h-8 w-full rounded border border-border bg-background p-0"
                            />
                        )}

                        {spec.hint && (
                            <p className="mt-1 text-xs text-muted-foreground">{spec.hint}</p>
                        )}
                    </div>
                );
            })}
        </div>
    );
}
