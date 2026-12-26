/**
 * The saved half of the live Collector's Cup count: every mint and sale it has
 * read, kept in the event store so a refresh reads only the blocks since the
 * last one.
 *
 * Rows are facts of finalized blocks and never change once saved. What they
 * mean (what is excluded, which entries stand) is decided by the counting core
 * on every count, so a console change needs no chain read here.
 *
 * A mark says how far a contract has been read. It moves only after its rows are
 * saved, so a failed read is read again, and each mark is true by itself, so two
 * instances reading at once cannot spoil it. The chain stays the truth: raising
 * `VERSION` rebuilds everything from the first block of the event, and the final
 * count reads the whole window without this record.
 */
import { CHUNK_SIZE } from "./genuary-chain";
import {
    computeCollectorsCup,
    type CupConsoleInputs,
    type CupCountResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { chunks, pool } from "./genuary-entry-read.mjs";
import { getGenuaryStorePrefix, hgetAll, hsetFields } from "./genuary-store";

const VERSION = 2;
const WRITE_SIZE = 500;
/**
 * Blocks before a mark that each read covers again, about 15 minutes. TzKT
 * answers from several servers, and one that is behind can miss a block another
 * has already called final.
 */
export const OVERLAP = 150;

/** A row under the id TzKT gave its event or operation, which orders rows by block. */
export interface LedgerRow<T> {
    readonly id: number;
    readonly row: T;
}

/** Reads after `afterLevel` (null for the whole window) up to and including `toLevel`. */
export interface CupLedgerSource {
    finalizedLevel(): Promise<number>;
    mints(
        generators: readonly string[],
        afterLevel: number | null,
        toLevel: number,
        saved: ReadonlySet<number>,
    ): Promise<LedgerRow<CupRawTransaction>[]>;
    sales(
        marketplaces: readonly string[],
        afterLevel: number | null,
        toLevel: number,
        saved: ReadonlySet<number>,
    ): Promise<LedgerRow<CupRawTransaction>[]>;
    /** Every wallet that held each generator's admin role in the window, up to `toLevel`. */
    admins(generators: readonly string[], toLevel: number): Promise<Map<string, string[]>>;
}

export interface CupField {
    readonly windowStartIso: string;
    readonly generators: readonly CupGeneratorInput[];
    readonly marketplaces: readonly string[];
    readonly consoleInputs: CupConsoleInputs;
}

interface ContractMark {
    readonly to: number;
}

/** One saved hash of rows, with what this count adds to it. */
class Rows<T> {
    private readonly rows: Map<number, T>;

    constructor(
        private readonly key: string,
        saved: Record<string, unknown>,
    ) {
        this.rows = new Map(Object.entries(saved).map(([id, row]) => [Number(id), row as T]));
    }

    get ids(): ReadonlySet<number> {
        return new Set(this.rows.keys());
    }

    async add(found: readonly LedgerRow<T>[]): Promise<void> {
        const fresh = found.filter(({ id }) => !this.rows.has(id));
        for (const part of chunks(fresh, WRITE_SIZE)) {
            await hsetFields(this.key, Object.fromEntries(part.map(({ id, row }) => [id, row])));
        }
        for (const { id, row } of fresh) this.rows.set(id, row);
    }

    inOrder(): T[] {
        return [...this.rows].sort(([a], [b]) => a - b).map(([, row]) => row);
    }
}

/**
 * What is left to read of `addresses` up to `toLevel`, those at the same mark
 * together. A mark is the block an address has been read up to, or null.
 */
export function stretches(
    addresses: Iterable<string>,
    markOf: (address: string) => number | null,
    toLevel: number,
): { readonly afterLevel: number | null; readonly part: string[] }[] {
    const byMark = new Map<number | null, string[]>();
    for (const address of new Set(addresses)) {
        const mark = markOf(address);
        if (mark !== null && mark >= toLevel) continue;
        byMark.set(mark, [...(byMark.get(mark) ?? []), address]);
    }
    return [...byMark].flatMap(([mark, group]) =>
        chunks(group, CHUNK_SIZE).map((part) => ({
            afterLevel: mark === null ? null : mark - OVERLAP,
            part,
        })),
    );
}

/** Brings the ledger up to the newest final block, then counts what it holds at that block. */
export async function countFromLedger(
    source: CupLedgerSource,
    field: CupField,
): Promise<CupCountResult> {
    const { windowStartIso, consoleInputs } = field;
    const keyOf = (rest: string) =>
        `${getGenuaryStorePrefix()}cup-ledger:v${VERSION}:${windowStartIso.slice(0, 10)}:${rest}`;
    const marksKey = keyOf("marks");

    // Marks come first, so every row a mark speaks for is there to be read after it.
    const marks = await hgetAll(marksKey);
    const [toLevel, savedTransactions] = await Promise.all([
        source.finalizedLevel(),
        hgetAll(keyOf("transactions")),
    ]);
    const transactions = new Rows<CupRawTransaction>(keyOf("transactions"), savedTransactions);
    const toRead = (kind: "mints" | "sales", addresses: Iterable<string>) =>
        stretches(
            addresses,
            (a) => (marks[`${kind}:${a}`] as ContractMark | undefined)?.to ?? null,
            toLevel,
        );
    const setMarks = (kind: "mints" | "sales", read: readonly string[]) =>
        hsetFields(
            marksKey,
            Object.fromEntries(
                read.map((a) => [`${kind}:${a}`, { to: toLevel } satisfies ContractMark]),
            ),
        );

    const addresses = field.generators.map((g) => g.address);
    await pool(toRead("mints", addresses), async ({ afterLevel, part }) => {
        await transactions.add(await source.mints(part, afterLevel, toLevel, transactions.ids));
        await setMarks("mints", part);
    });

    // A marketplace read once stays in the count when the router's history does not answer.
    const marketplaces = new Set([
        ...field.marketplaces,
        ...Object.keys(marks).flatMap((f) => (f.startsWith("sales:") ? f.slice(6) : [])),
    ]);
    await pool(toRead("sales", marketplaces), async ({ afterLevel, part }) => {
        await transactions.add(await source.sales(part, afterLevel, toLevel, transactions.ids));
        await setMarks("sales", part);
    });

    const admins = await source.admins(addresses, toLevel);
    const generators = new Map(
        field.generators.map((g) => [
            g.address,
            { ...g, windowAdmins: g.blocklisted ? [] : [...(admins.get(g.address) ?? [])] },
        ]),
    );
    const upToLevel = (row: { readonly level?: number }) => (row.level ?? 0) <= toLevel;
    const counting = transactions
        .inOrder()
        .filter((tx) => generators.has(tx.generator) && upToLevel(tx));

    return computeCollectorsCup({
        windowStartIso,
        stateLevel: toLevel,
        generators: [...generators.values()],
        transactions: counting,
        consoleInputs,
    });
}
