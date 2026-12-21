# Genuary 2027 Draw Specification

Each day's winner is drawn at random from all valid entries for that UTC day, including free entries received by email. The winner is posted on the Genuary page once the draw is recorded.

For entry tag rules, see [entry spec](https://aleatory.art/docs/genuary-tags).

## Eligibility and exclusions

1. Entrants for day N are the distinct confirmed creator wallets with at least one entry for day N (see [entry spec](https://aleatory.art/docs/genuary-tags)): a generator whose code was sealed during day N (UTC) and which carries `genuary27` or `genuary2027` at day N's cutoff (Jan N+1 00:00 UTC), plus that day's free entries received by email. Blocklisted generators are excluded from entries.
2. Wallets on the ineligible list ([/genuary/ineligible.json](https://aleatory.art/genuary/ineligible.json)) are removed before each draw: jury members and disqualified wallets. Wallets that already have 2 daily draw wins are also removed. Invited artists choose their own days and are eligible for every prize.
3. The remaining addresses are sorted ascending (plain string compare), and one winner is drawn at random.
4. If there are no eligible entrants, there is no winner, and that day's prize rolls into the next day's draw (Day 31's prize rolls into the grand prize).

## Free entries from CSV

`scripts/genuary-draw.mjs` accepts a local CSV file with `--free-entries <path.csv>` in addition to JSON files and URLs:

- Comma-separated rows with optional double-quoted fields (escaped quotes `""` supported).
- The wallet column is the first header matching `address`, `wallet`, `tezos_address`, or `tezos address` (case-insensitive).
- With no matching header, the script selects the first column containing Tezos wallet addresses.
- Addresses are trimmed, validated, and deduplicated. Invalid rows are skipped, with the skipped count and line numbers printed next to the loaded free-entry count in both human and `--json` output.

## Published record

Each recorded daily draw lists:

- The day number `N` and UTC cutoff timestamp.
- Every factory queried (deduplicated from the Router contract).
- Every matching entry (generator address, seal time, tags, and confirmed creators).
- The full entrant list before exclusions, every excluded generator or wallet with its exact reason (`Blocklisted`, `Ineligible`, or `max-wins`), and the sorted eligible list.
- The winning wallet (or rollover notice when there are no eligible entrants, rolling into day `N+1` or the grand prize on Day 31).

Generators on Aleatory's published blocklist ([/genuary/blocklist.json](https://aleatory.art/genuary/blocklist.json)) are listed explicitly on draw pages as excluded with the reason `Blocklisted`.
