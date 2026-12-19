/**
 * Static code-level generator blocklist mirrored from `src/lib/blocklist.ts`.
 * Parity with `src/lib/blocklist.ts` is asserted by `src/lib/genuary-phase3.test.ts`.
 */
import { NETWORK, type Network } from "./config";

const GENERATORS: Record<Network, readonly string[]> = {
    shadownet: ["KT1Q9PqMtkiwFxhofbb2mAbP1UFoLYaHsg2s"],
    mainnet: ["KT1JY8Sa1wU79hwRRi8PBj6awwU7Md4U18q7"],
};

export const CODE_BLOCKED_GENERATORS: ReadonlySet<string> = new Set(GENERATORS[NETWORK]);
