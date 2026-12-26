export type TzktGet = <T>(path: string) => Promise<T | null>;

/** A generator as its factory's list gives it, with the storage the reads go by. */
export interface ListedGenerator {
    readonly address: string;
    readonly alias?: string | null;
    readonly firstActivityTime?: string;
    readonly lastActivityTime?: string;
    /** The level of the last operation that touched it. */
    readonly lastActivity?: number;
    /** Null on the templates that sealed their code when they were deployed. */
    readonly sealed?: unknown;
    /** Null on the templates older than collaborations. */
    readonly confirmed?: unknown;
    readonly administrator?: unknown;
}

/** What a generator held at one block. `content` is its metadata document, in hex. */
export interface GeneratorState {
    readonly content: unknown;
    readonly confirmed?: unknown;
    readonly administrator: unknown;
}

export interface SealedGenerator {
    readonly address: string;
    readonly name: string;
    readonly sealedAt: string;
    readonly day: number;
    readonly tagsAtCutoff: unknown;
    readonly creators: string[];
    /** The document's own cover address, as the artist wrote it. */
    readonly cover?: string;
}

export const GENERATORS_AT_ONCE: number;
export const DOCUMENTS_AT_ONCE: number;

export function chunks<T>(items: readonly T[], size: number): T[][];
export function pool<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]>;
export function pages<Row>(get: TzktGet, path: string, size?: number): Promise<Row[]>;

export function paced(
    read: <T>(path: string) => Promise<T | null>,
    everyMs?: number,
    attempts?: number,
): TzktGet;
export function whole<V>(found: Map<string, V>, addresses: readonly string[]): Map<string, V>;
export function listGenerators(get: TzktGet, factory: string): Promise<ListedGenerator[]>;
export function inWindow(
    lists: readonly (readonly ListedGenerator[])[],
    windowStartIso: string,
    windowEndIso: string,
): ListedGenerator[];
export function readSealTimes(
    get: TzktGet,
    generators: readonly ListedGenerator[],
): Promise<Map<string, string | null>>;
export function readDocuments(
    get: TzktGet,
    addresses: readonly string[],
    at?: (address: string) => number | null,
): Promise<Map<string, string>>;
export function readStates(
    get: TzktGet,
    wanted: readonly { readonly generator: ListedGenerator; readonly level: number | null }[],
    head: number,
    done?: (found: ReadonlyMap<string, GeneratorState>) => Promise<void>,
): Promise<Map<string, GeneratorState>>;
export function readDocument(hex: unknown): { name?: string; tags?: unknown; cover?: string };
export function creatorsOf(state: {
    readonly confirmed?: unknown;
    readonly administrator?: unknown;
}): string[];
export function readSealed(
    get: TzktGet,
    factories: readonly string[],
    of: {
        readonly windowStartIso: string;
        readonly windowEndIso: string;
        readonly dayOf: (sealedAt: string) => number | null;
        readonly stateLevelOf: (day: number) => Promise<number | null>;
    },
): Promise<SealedGenerator[]>;
export function readHandovers(
    get: TzktGet,
    addresses: readonly string[],
    afterLevel?: number | null,
): Promise<
    {
        readonly target?: { readonly address?: string };
        readonly sender?: { readonly address?: string };
        readonly level: number;
        readonly timestamp: string;
    }[]
>;
export function readWindowAdmins(
    get: TzktGet,
    addresses: readonly string[],
    of: { readonly startIso: string; readonly endIso: string; readonly level?: number | null },
): Promise<Map<string, string[]>>;
export function readStorageHistory<Row>(
    get: TzktGet,
    address: string,
    most?: number,
): Promise<Row[]>;
