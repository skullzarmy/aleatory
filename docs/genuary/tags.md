# Genuary 2027 Tag Specification

Public tag format for **Genuary 2027 on Aleatory** (Jan 1 to 31, 2027 UTC). Anyone can publish an entry without asking, and anyone can reproduce entry counts directly from Tezos chain state using these rules.

For the daily random draw method, see [draw.md](draw.md).

## Required tags

An entry is a generator published on Aleatory carrying two TZIP-21 tags in its metadata:

| Tag | Format | Example |
|---|---|---|
| Event tag | `genuary27` | `genuary27` |
| Day tag | `day-NN` (`day-01` through `day-31`, zero-padded) | `day-01` |

Both tags must be present on the same generator.

- Single-digit days must be zero-padded (`day-01`, `day-09`). `day-1` does not match.
- Valid day numbers are `01` through `31`. `day-00` and `day-32` do not match.

### Example

For Day 1, set these two tags alongside any other tags you want (up to the 10-tag limit):

```json
["genuary27", "day-01"]
```

## Normalization and matching

Tag matching follows `cleanTags` in `provider/metadata.ts`:

1. Each tag is trimmed of leading and trailing whitespace.
2. Each tag is truncated to 32 Unicode code points and trimmed again.
3. Duplicate tags (case-insensitive) are removed, keeping the first occurrence.
4. At most 10 tags are kept per generator (the first 10 after deduplication).
5. Matching against `genuary27` and `^day-(0[1-9]|[12]\d|3[01])$` is case-insensitive.

### Multiple day tags

A generator counts for at most one day. If a generator carries several valid `day-NN` tags (for example `day-05` and `day-02`), it counts for the **lowest** day (`day-02`).

## Where tags live and cutoff rules

Tags live in the generator's TZIP-21 metadata document (`metadata["content"].tags`), written when the generator is published and carried into its pending and rendered piece metadata. An artist can update `metadata["content"]` via the collection contract's `set_metadata("content", ...)` entrypoint, so Genuary counts entries from **chain history at each day's cutoff block**:

- A generator is an entry for day `N` if, at day `N`'s cutoff block (`Jan N+1 00:00 UTC`, or `Feb 1 00:00 UTC` for Day 31), it is sealed (`code_sealed === true`), was sealed on or after `2027-01-01 00:00 UTC`, and carries both `genuary27` and `day-NN`.
- A generator counts for **one day only**: the first day whose cutoff it qualified at. Retagging later does not move it or enter it twice.
- Edits after a day's cutoff never change that day's entries or result.
- If several valid `day-NN` tags are present at a cutoff, the lowest day applies.

## Entrants and collaborations

An **entrant** for day `N` is a distinct creator wallet that published at least one valid entry for day `N`.

- On a solo generator, the creator is the generator's `administrator`.
- On a collaboration, every wallet in on-chain `collab.confirmed` counts as a creator. Unconfirmed invitations do not count.
- Publishing multiple entries for the same day enters a wallet once for that day's draw.

## Tools

Any tools are allowed, including LLM-assisted code. Entrants are encouraged to share how a piece was made. Aleatory performs no AI detection and applies no badges for or against any tool.
