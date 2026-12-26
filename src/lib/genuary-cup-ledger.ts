/**
 * The saved half of the live Collector's Cup count: every mint, sale and
 * transfer it has read, kept in the event store so a refresh reads only the
 * blocks since the last one.
 *
 * Rows are facts of finalized blocks and never change once saved. What they
 * mean (who is linked, what is excluded, which entries stand) is decided by the
 * counting core on every count, so a console change needs no chain read here.
 *
 * A mark says how far a contract, or the set of wallets, has been read. It moves
 * only after its rows are saved, so a failed read is read again, and each mark is
 * true by itself, so two instances reading at once cannot spoil it. The chain
 * stays the truth: raising `VERSION` rebuilds everything from the first block of
 * the event, and the final count reads the whole window without this record.
 */
import { CHUNK_SIZE, chunkArray, runPool } from "./genuary-chain";
import {
    computeCollectorsCup,
    type CupChainTransfer,
    type CupConsoleInputs,
    type CupCountResult,
    type CupGeneratorInput,
    type CupRawTransaction,
} from "./genuary-cup-core.mjs";
import { getGenuaryStorePrefix, hgetAll, hsetFields } from "./genuary-store";

const VERSION = 2;
const WRITE_SIZE = 500;
/**
 * Blocks before a mark that each read covers again, about 15 minutes. TzKT
 * answers from several servers, and one that is behind can miss a block another
 * has already called final.
 */
const OVERLAP = 150;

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
    transfers(
        senders: readonly string[],
        /** Null for transfers to anybody. */
        targets: readonly string[] | null,
        afterLevel: number | null,
        toLevel: number,
    ): Promise<LedgerRow<CupChainTransfer>[]>;
    /** Generators whose admin role was accepted by somebody new. */
    handedOver(
        generators: readonly string[],
        afterLevel: number,
        toLevel: number,
    ): Promise<string[]>;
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
    /** On a generator, the wallets that held its admin role up to `to`. */
    readonly admins?: readonly string[];
}

/** Every plain transfer between two of `wallets` up to block `to` is saved. */
interface TransferMark {
    readonly to: number;
    readonly wallets: readonly string[];
}

const TRANSFERS = "transfers";

/** Wallets one read of transfers names on each side, which together fit a request line. */
const WALLETS_AT_ONCE = 80;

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
        for (const part of chunkArray(fresh, WRITE_SIZE)) {
            await hsetFields(this.key, Object.fromEntries(part.map(({ id, row }) => [id, row])));
        }
        for (const { id, row } of fresh) this.rows.set(id, row);
    }

    inOrder(): T[] {
        return [...this.rows].sort(([a], [b]) => a - b).map(([, row]) => row);
    }
}

const from = (mark: number) => mark - OVERLAP;

/** The buyers with the sellers and creators they bought from, whose transfers can link them. */
function walletsOf(
    transactions: readonly CupRawTransaction[],
    generators: ReadonlyMap<string, CupGeneratorInput>,
): string[] {
    const wallets = new Set<string>();
    for (const tx of transactions) {
        const generator = generators.get(tx.generator);
        const others =
            tx.kind === "mint"
                ? [...(generator?.creators ?? []), ...(generator?.windowAdmins ?? [])]
                : [tx.seller ?? ""];
        for (const other of others) {
            if (other && other !== tx.wallet) wallets.add(tx.wallet).add(other);
        }
    }
    return [...wallets];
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
    const [toLevel, savedTransactions, savedTransfers] = await Promise.all([
        source.finalizedLevel(),
        hgetAll(keyOf("transactions")),
        hgetAll(keyOf(TRANSFERS)),
    ]);
    const transactions = new Rows<CupRawTransaction>(keyOf("transactions"), savedTransactions);
    const transfers = new Rows<CupChainTransfer>(keyOf(TRANSFERS), savedTransfers);
    const markOf = (kind: "mints" | "sales", address: string) =>
        marks[`${kind}:${address}`] as ContractMark | undefined;

    /** Contracts still to read, those at the same mark together. */
    const stretches = (kind: "mints" | "sales", addresses: Iterable<string>) => {
        const byMark = new Map<number | null, string[]>();
        for (const address of new Set(addresses)) {
            const mark = markOf(kind, address)?.to ?? null;
            if (mark !== null && mark >= toLevel) continue;
            byMark.set(mark, [...(byMark.get(mark) ?? []), address]);
        }
        return [...byMark].flatMap(([mark, group]) =>
            chunkArray(group, CHUNK_SIZE).map((part) => ({
                afterLevel: mark === null ? null : from(mark),
                part,
            })),
        );
    };

    const admins = new Map(
        field.generators.map(({ address }) => [address, markOf("mints", address)?.admins ?? []]),
    );
    await runPool(
        stretches(
            "mints",
            field.generators.map((g) => g.address),
        ),
        async ({ afterLevel, part }) => {
            await transactions.add(await source.mints(part, afterLevel, toLevel, transactions.ids));
            const asked =
                afterLevel === null ? part : await source.handedOver(part, afterLevel, toLevel);
            if (asked.length > 0) {
                const held = await source.admins(asked, toLevel);
                for (const address of asked) admins.set(address, held.get(address) ?? []);
            }
            await hsetFields(
                marksKey,
                Object.fromEntries(
                    part.map((address) => [
                        `mints:${address}`,
                        { to: toLevel, admins: admins.get(address) } satisfies ContractMark,
                    ]),
                ),
            );
        },
    );

    // A marketplace read once stays in the count when the router's history does not answer.
    const marketplaces = new Set([
        ...field.marketplaces,
        ...Object.keys(marks).flatMap((f) => (f.startsWith("sales:") ? f.slice(6) : [])),
    ]);
    await runPool(stretches("sales", marketplaces), async ({ afterLevel, part }) => {
        await transactions.add(await source.sales(part, afterLevel, toLevel, transactions.ids));
        await hsetFields(
            marksKey,
            Object.fromEntries(
                part.map((address) => [`sales:${address}`, { to: toLevel } satisfies ContractMark]),
            ),
        );
    });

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

    const wallets = walletsOf(counting, generators);
    const mark = marks[TRANSFERS] as TransferMark | undefined;
    let known = mark?.wallets ?? [];
    const readTransfers = async (
        reads: readonly (() => Promise<LedgerRow<CupChainTransfer>[]>)[],
        field: readonly string[],
    ) => {
        const found = (await runPool(reads, (read) => read())).flat();
        const inField = new Set(field);
        await transfers.add(
            found.filter(({ row }) => inField.has(row.from) && inField.has(row.to)),
        );
        await hsetFields(marksKey, {
            [TRANSFERS]: { to: toLevel, wallets: field } satisfies TransferMark,
        });
        known = field;
    };
    if (mark && mark.to < toLevel) {
        const stretch = chunkArray(known, WALLETS_AT_ONCE).map(
            (senders) => () => source.transfers(senders, null, from(mark.to), toLevel),
        );
        await readTransfers(stretch, known);
    }
    // A wallet new to the field may have sent or been sent tez before it bought anything.
    // Each part is marked as it is read, so a count cut short goes on from there.
    const knownSet = new Set(known);
    const joining = wallets.filter((w) => !knownSet.has(w));
    for (const part of chunkArray(joining, WALLETS_AT_ONCE)) {
        const before = chunkArray(known, WALLETS_AT_ONCE);
        await readTransfers(
            [
                () => source.transfers(part, part, null, toLevel),
                ...before.flatMap((others) => [
                    () => source.transfers(part, others, null, toLevel),
                    () => source.transfers(others, part, null, toLevel),
                ]),
            ],
            [...known, ...part],
        );
    }

    const inField = new Set(wallets);
    return computeCollectorsCup({
        windowStartIso,
        stateLevel: toLevel,
        generators: [...generators.values()],
        transactions: counting,
        chainTransfers: transfers
            .inOrder()
            .filter((t) => inField.has(t.from) && inField.has(t.to) && upToLevel(t)),
        consoleInputs,
    });
}
