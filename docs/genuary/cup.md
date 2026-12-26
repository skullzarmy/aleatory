# Collector's Cup counting

Public specification for counting the **Genuary 2027 Collector's Cup** on Aleatory. Every input comes from Tezos chain state and files published on [aleatory.art](https://aleatory.art), so anyone can reproduce the standings to the mutez.

For the rules of the Cup, see [Collector's Cup rules](https://aleatory.art/genuary/cup/rules). For which generators qualify as Genuary 2027 entries, see [entry spec](https://aleatory.art/docs/genuary-tags).

## Window and block time

A transaction is inside the Collector's Cup window when its block timestamp is at or after the window start and strictly before the window end, in UTC:

- **Start (inclusive):** `2027-01-01T00:00:00.000Z`
- **End (exclusive):** `2027-02-01T00:00:00.000Z`

On a rehearsal deploy, the window runs for 31 days from the configured rehearsal start date at `00:00:00 UTC`.

Only applied operations (`status === "applied"`) count. Totals and amounts are integer mutez, serialized as strings in JSON.

A piece counts only when its generator is a Genuary 2027 entry under the [entry spec](https://aleatory.art/docs/genuary-tags).

## Counted transactions

Three transaction kinds count toward a wallet's total, read from TzKT contract events and their matching operation contents:

| Kind | Event source | Wallet | Amount field | Fee fields |
| --- | --- | --- | --- | --- |
| Mint (`mint`) | `mint` event on a Genuary generator | `payload.buyer` | `payload.paid` (mint price plus render fee) | `bakerFee + storageFee + allocationFee` of the `mint` operation content |
| Marketplace buy (`buy`) | `sale` event with `payload.listing_id` on an Aleatory marketplace | `payload.buyer` | `payload.price` | `bakerFee + storageFee + allocationFee` of the `buy` operation content |
| Accepted offer (`offer`) | `sale` event with `payload.offer_id` on an Aleatory marketplace | `payload.buyer` | `payload.price` | `bakerFee + storageFee + allocationFee` of the matching `make_offer` operation content |

For an accepted offer, the `make_offer` operation is matched by finding the `offer` event with the same `payload.offer_id` on the same marketplace contract. The accepted offer is counted at the **acceptance block** (its timestamp, level, and operation hash), carrying the network fees paid when the offer was placed.

Network fees are taken solely from the single operation content (`event.transactionId`) that called the entrypoint. In a batched operation, fees from other contents in the batch are excluded.

## Marketplace lineage

Marketplace sales are scanned across every marketplace contract the Aleatory router has ever named, read from the router's storage history (`/v1/contracts/{router}/storage/history`). Because the first marketplace is set at origination and emits no adoption event, reading storage history guarantees no retired marketplace is missed.

## Exclusions

Every excluded transaction stays in the published output with its code, plain reason, and supporting evidence:

| Code | Rule | Reason shown |
| --- | --- | --- |
| `blocklisted` | The generator is on Aleatory's published blocklist ([/genuary/blocklist.json](https://aleatory.art/genuary/blocklist.json)). | Generator on the Genuary blocklist |
| `contract-sender` | The buyer is a `KT1` contract address. | Sent from a contract address |
| `ineligible` | During any part of the window, the wallet appears on the effective Genuary ineligible list ([/genuary/ineligible.json](https://aleatory.art/genuary/ineligible.json), including dated jurors) or the Cup's own ineligible list. A wallet linked to a juror is one participant with them, so it takes this code too. | Wallet not eligible for the Cup |
| `disqualified` | Aleatory disqualified the wallet in the console. | Wallet disqualified: {reason} |
| `excluded` | Aleatory excluded this specific transaction (by operation hash, and content index for multi-content batches) in the console. | Excluded by Aleatory: {reason} |
| `own-generator` | The buyer is a creator of the piece's generator: confirmed creators at the entry's cutoff, plus any wallet that held the generator's `administrator` role at any point during the window. | Piece from the collector's own generator |
| `self` | Seller and buyer are the same wallet. | Bought from the same wallet |
| `sold-back` | A token sold by wallet A to wallet B on an Aleatory marketplace is later sold by B back to A inside the window. Both sales receive this code. | Sold back to its previous seller |
| `linked-wallet` | The buyer is linked to the seller (for marketplace buys and accepted offers) or to a creator of the generator (for mints). | Bought from a linked wallet |

## Linked wallets

Wallet links are pairwise and symmetric:

- **Chain links:** two wallets are linked when either sent tez directly to the other in an applied plain transfer (`amount > 0`, no entrypoint or `default`) with a block timestamp inside the window. Links are checked only between a buyer and the seller or creators of a transaction being evaluated. The evidence is the transfer's operation hash.
- **Console links:** Aleatory may link two wallets in the console with a published reason.

## Tie-break

Each eligible wallet's total is the sum of `amountMutez + feesMutez` across all of its counted transactions. Standings sort:

1. Highest `totalMutez` first.
2. When totals are equal to the mutez, earliest block timestamp of the wallet's last counted transaction (`reachedAt`).
3. Lower TzKT operation id (`reachedOpId`) of that last counted transaction.

## Console inputs

All operator-supplied inputs are published with timestamps and reasons:

- Effective Genuary blocklist: [https://aleatory.art/genuary/blocklist.json](https://aleatory.art/genuary/blocklist.json)
- Effective Genuary ineligible list (including dated jurors): [https://aleatory.art/genuary/ineligible.json](https://aleatory.art/genuary/ineligible.json)
- Collector's Cup inputs (Cup ineligible wallets with dated periods, console links, disqualifications, excluded transactions): [https://aleatory.art/genuary/cup/inputs.json](https://aleatory.art/genuary/cup/inputs.json)
- Finalized Collector's Cup result: [https://aleatory.art/genuary/cup/result.json](https://aleatory.art/genuary/cup/result.json)

The SHA-256 hash of the canonical JSON of these inputs is stored as `inputsHash` in the output so anyone running the script can confirm both counts used identical inputs.

## Verify with the script

Run from a clone of [github.com/skullzarmy/aleatory](https://github.com/skullzarmy/aleatory) with Node 20 or later (no `npm install` required):

```bash
node scripts/genuary-cup.mjs
```

Options:

- `--network mainnet|shadownet` (default `mainnet`)
- `--site <url>` (defaults to `https://aleatory.art` on mainnet)
- `--inputs <path-or-url>` (override [https://aleatory.art/genuary/cup/inputs.json](https://aleatory.art/genuary/cup/inputs.json))
- `--window-start <iso>` (for rehearsal windows)
- `--offline <dir>` (run from local snapshot files without network calls)
- `--json` (emit structured JSON)

The script fetches Tezos chain state at the finalized `stateLevel`, recomputes the standings with the shared core, and compares every wallet's rank and mutez total plus `inputsHash` against the published [result.json](https://aleatory.art/genuary/cup/result.json). A match means every ranked wallet agrees to the mutez and `inputsHash` is identical; any difference prints the mutez delta and exits non-zero.
