# Genuary 2027 Draw Specification

Each day's winner is drawn at random from all valid entries for that UTC day, including free entries received by email. The winner is posted on the Genuary page once the draw is recorded.

For entry tag rules, see [entry spec](https://aleatory.art/docs/genuary-tags).

## Eligibility and exclusions

1. Entrants for day N are the distinct confirmed creator wallets with at least one entry for day N (see [entry spec](https://aleatory.art/docs/genuary-tags)): a generator whose code was sealed during day N (UTC) and which carries `genuary27` or `genuary2027` at day N's cutoff (Jan N+1 00:00 UTC), plus that day's free entries received by email. Blocklisted generators are excluded from entries.
2. Wallets on the ineligible list ([/genuary/ineligible.json](https://aleatory.art/genuary/ineligible.json)) are removed before each draw: jury members and disqualified wallets. Wallets that already have 2 daily draw wins are also removed. Invited artists choose their own days and are eligible for every prize.
3. The remaining addresses are sorted ascending (plain string compare), and one winner is drawn at random.
4. If there are no eligible entrants, there is no winner, and that day's prize rolls into the next day's draw (Day 31's prize rolls into the grand prize).

## Free entries

An emailed entry names its day and counts for that day if it arrives any time before the day's cutoff, including before the event starts. It is added in the admin console under **Free entries**, with its day and the time it was received, and can be changed there until that day is drawn.

`scripts/genuary-draw.mjs` draws from the entries stored for the day. `--free-entries` adds more from a file or URL, and a wallet in both keeps its stored entry, so nothing stored is lost. A dry run with the store settings uses that same list. Without them it uses the list the site has published for the day.

`--free-entries <path.csv>` reads a local CSV file, and JSON files and URLs work too:

- Comma-separated rows with optional double-quoted fields (escaped quotes `""` supported).
- The wallet column is the first header matching `address`, `wallet`, `tezos_address`, or `tezos address` (case-insensitive).
- The work link column is the first header matching `workUrl`, `work_url`, `work`, or `link` (case-insensitive).
- The received time column is the first header matching `receivedAt`, `received_at`, or `received` (case-insensitive).
- With no matching wallet header, the script selects the first column containing Tezos wallet addresses.
- Each entry is stored as `{ address, workUrl, receivedAt }`. Addresses are trimmed, validated, and deduplicated. Rows with an invalid wallet or missing `workUrl` or `receivedAt` are skipped, with the skipped count, line numbers, and reasons printed next to the loaded free-entry count in both human and `--json` output. Each `receivedAt` must be a valid UTC timestamp before the day's cutoff (00:00 UTC the next day).
- A dry run lists skipped rows and invalid or late `receivedAt` values. `--write` refuses to write when any row is skipped, or when any row or stored entry has an invalid, non-UTC, or late `receivedAt`.

## Recording a draw

`scripts/genuary-draw.mjs` runs as a dry run by default, printing the computed result, the Upstash Redis keys and fields it would write, the free entries it would store, and any record already stored for that day. Pass `--write` to record the day in Upstash Redis and revalidate the public site:

```sh
node scripts/genuary-draw.mjs --day 2 --network mainnet --write
```

Flags and environment:

- `--write` reads Days 1..N-1 from the stored `results` hash (and forfeits from the `forfeits` hash) without redrawing earlier days, stopping if any earlier day has no stored result. It refuses on skipped CSV rows or invalid/late `receivedAt` timestamps, and writes free entries and result together in one step. If the day's stored entries or result changed while the draw ran, it stores nothing and says to run it again.

- `--context <ctx>` scopes the store key prefix (default `production`).
- `--overwrite` replaces an existing result for the day and prints the old winner next to the new one. Without `--overwrite`, `--write` exits non-zero when a result already exists.
- `--note "<text>"` attaches a `note` field to the stored draw result (for rehearsal or test draws).
- `--json` prints the stored records on `--write`, or the computed result and dry-run store preview without `--write`.
- Environment variables: `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (required for `--write`, optional for dry-run store inspection), plus `ALEATORY_SITE_URL` and `REVALIDATE_TOKEN` to refresh the `genuary` cache tag after writing.

## Published record

Each recorded daily draw lists:

- The day number `N` and UTC cutoff timestamp.
- Every factory queried (deduplicated from the Router contract).
- Every matching entry (generator address, seal time, tags, and confirmed creators).
- The full entrant list before exclusions, every excluded generator or wallet with its exact reason (`Blocklisted`, `Ineligible`, or `max-wins`), and the sorted eligible list.
- The winning wallet (or rollover notice when there are no eligible entrants, rolling into day `N+1` or the grand prize on Day 31).

Generators on Aleatory's published blocklist ([/genuary/blocklist.json](https://aleatory.art/genuary/blocklist.json)) are listed explicitly on draw pages as excluded with the reason `Blocklisted`.
