# Genuary 2027 Draw Specification

Public method for selecting the daily random draw winner for **Genuary 2027 on Aleatory**. Every input comes from Tezos chain state and public configuration files in this repository so anyone can rerun a draw and verify the result independently.

For entry tag rules, see [tags.md](tags.md).

## Draw method

1. Entrants for day N are the distinct confirmed creator wallets with at least one generator that qualifies for day N at day N's cutoff block (default **Jan N+1 00:00 UTC**, kept in config): sealed on or after `2027-01-01 00:00 UTC`, carrying `genuary27` and `day-NN` at that cutoff block, and not already counted for an earlier day (see [tags.md](tags.md)).
2. Remove wallets that already have 2 draw wins. Invited artists choose their own days and are eligible for every prize.
3. Sort the remaining addresses ascending (plain string compare).
4. Seed: the hash of the first block with timestamp ≥ the cutoff.
5. Winner index = `BigInt('0x' + sha256(seed + ':' + N)) % count`.
6. If there are no eligible entrants, there's no winner, and that day's prize rolls into the next day's draw (Day 31's prize rolls into the grand prize).

## Exact encoding and verification rules

To prevent ambiguity across languages and runtimes:

- `N` is the unpadded base-10 day number (`1` through `31`), matching JavaScript string concatenation `seed + ":" + N` (for example `BL...xyz:1` for Day 1, `BL...xyz:15` for Day 15).
- `seed` is the Base58Check Tezos block hash string of the first block whose timestamp is `>=` the day's UTC cutoff (for example `2027-01-02T00:00:00Z` for Day 1, `2027-02-01T00:00:00Z` for Day 31).
- `sha256(...)` hashes the UTF-8 bytes of `seed + ":" + N` and returns the 64-character lowercase hexadecimal digest.
- `count` is `BigInt(eligibleEntrants.length)`, and the winner is `eligibleEntrants[Number(index)]`.
- Sorting in step 3 uses lexicographic code-unit order (`a < b ? -1 : a > b ? 1 : 0`), matching standard UTF-16/ASCII string comparison for Tezos addresses (`tz1`, `tz2`, `tz3`, `KT1`).

### Worked check

With `seed = "BLockHashExample11111111111111111111111111111111111"`, `N = 1`, and `count = 4`:

```js
const crypto = require("node:crypto");
const digest = crypto
    .createHash("sha256")
    .update(`${seed}:${N}`, "utf8")
    .digest("hex");
const index = Number(BigInt(`0x${digest}`) % BigInt(count));
```

## Transparency and exclusions

Each daily draw run prints and records:

- The day number `N`, UTC cutoff timestamp, Tezos block level, block timestamp, and block hash (`seed`).
- Every factory queried (deduplicated from the Router contract).
- Every matching entry (generator address, origination time, tags, confirmed creators, and whether the generator is on `src/lib/blocklist.ts` for display hiding).
- The full entrant list before exclusions, every excluded wallet with its exact reason (`max-wins`), and the final sorted eligible list.
- The computed SHA-256 digest, winner index, and winning wallet (or rollover notice when `count === 0`, rolling into day `N+1` or the grand prize on Day 31).

`src/lib/blocklist.ts` governs website display only. On-chain entries are never silently omitted from counts or draws; any entry matching the display blocklist is flagged explicitly in the draw output.
