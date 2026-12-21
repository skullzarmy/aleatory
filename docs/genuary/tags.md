# Genuary 2027 Entry Specification

How entries are counted for **Genuary 2027 on Aleatory** (Jan 1 to 31, 2027, UTC). Anyone can enter without asking, and anyone can recount entries from Tezos chain data using these rules. For the daily draw, see [draw spec](https://aleatory.art/docs/genuary-draw).

## The tag

An entry is a generator published on Aleatory with the tag `genuary27` or `genuary2027` in its TZIP-21 metadata. Either tag counts in full.

```json
["genuary27"]
```

A day tag such as `day-07` is optional. It helps people browse entries; the day a piece counts for comes from when it was sealed.

## Which day a piece counts for

A piece counts for the **UTC date of the block that sealed its code**. For most pieces, that's the block that published it.

- Day N runs from Jan N 00:00:00 to 23:59:59 UTC. Its cutoff is Jan N+1 00:00:00 UTC (Feb 1 for Day 31).
- The window opens at 2027-01-01 00:00:00 UTC and closes at 2027-02-01 00:00:00 UTC. Pieces sealed inside it are entries.
- The event tag must be on the piece at its day's cutoff block.
- Each piece counts once, for the day it was sealed.
- Generators on Aleatory's published blocklist ([/genuary/blocklist.json](https://aleatory.art/genuary/blocklist.json)) are set aside and listed on draw pages as excluded.

## Matching

Tags are matched after `cleanTags` in provider/metadata.ts: trimmed, truncated to 32 Unicode code points, deduplicated case-insensitively, and capped at 10 per generator. `genuary27` and `genuary2027` match case-insensitively.

## Entrants and collaborations

An entrant for day N is a distinct creator wallet with at least one entry for day N. On a solo generator, the creator is its `administrator`. On a collaboration, every wallet in `collab.confirmed` at the day's cutoff block is a creator. Several entries on one day enter a wallet once.

## Tools

Any tools are allowed, including AI-assisted code. Entrants are encouraged to say how a piece was made. Aleatory does no AI detection and gives no badges for or against any tool.
