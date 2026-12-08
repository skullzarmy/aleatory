# Genuary 2027 Phase 3 Implementation Plan

Implementation plan for **Genuary 2027 on Aleatory** (Phase 3). No Phase 3 code begins until Joe reviews and approves this plan.

Related public specifications:
- Tag format: [tags.md](tags.md)
- Daily draw method: [draw.md](draw.md)

## Schedule and scope

- **Target ship date for all Must items**: Dec 20, 2026.
- **Rehearsal window**: Dec 21 to 27, 2026 (publish a test generator with `genuary27` and a day tag on mainnet, run the draw script against it, verify `/genuary` end to end).
- **Cut line**: Must items (#1, #2, #3, #4, #7) take priority. Should items (#5, #6) ship after all Must items pass end-to-end verification; anything unfinished by Dec 20 is cut or handled manually.
- **PR discipline**: One small PR per item, each with unit tests, lint/typecheck/build passing, and desktop/mobile screenshots (light and dark) for UI changes.

Total estimated effort: **~4.5 days** for Must items (#1, #2, #3, #4, #7) plus **~1.5 days** for Should items (#5, #6).

---

## Phase 3 items

### 1. Studio pre-fill (Must)

- **Approach**:
  - Add a Genuary entry point from each active/past day card on `/genuary` linking to `/studio/new?genuary=NN` (and `/studio?genuary=NN` for selecting or creating a draft).
  - Add a "Genuary 2027" toggle/day picker inside `src/app/studio/new/page.tsx` and `src/components/studio/MetadataPanel.tsx` / `src/components/studio/DeployForm.tsx`.
  - When enabled, pre-fill `genuary27` and `day-NN` into the draft's `tags` array through `TagInput`'s data model, replacing any existing `day-NN` tag when the user changes the selected day, and clamping gracefully so total tags never exceed `TagInput`'s 10-tag cap (if 9 or 10 non-Genuary tags already exist, surface an inline message showing how many tags to remove before adding both required tags, never silently dropping artist tags).
  - Default the selected day to today's UTC day during Jan 1 to 31, 2027, and to Day 1 before Jan 1, 2027.
  - Display a clear pre-publish reminder in `src/components/studio/DeployForm.tsx` (and `src/components/studio/PreflightModal.tsx`) whenever a draft carries `genuary27`: `"Genuary entry? Check genuary27 and the day tag are both set."`
- **Files touched**:
  - Existing: `src/components/studio/MetadataPanel.tsx`, `src/components/studio/DeployForm.tsx`, `src/components/studio/PreflightModal.tsx`, `src/app/studio/new/page.tsx`, `src/app/studio/page.tsx`
  - Phase 1 module (from PR #246): `(phase 1) src/lib/genuary.ts`, `(phase 1) src/lib/genuary.test.ts`
  - Planned new: `(new) src/components/studio/GenuaryTagHelper.tsx`
- **Data source**: Client-side UTC clock (`new Date().getUTCDate()` when UTC year/month is Jan 2027) and query parameter `?genuary=NN`; draft tags persisted in browser IndexedDB via `src/lib/draft.ts`.
- **Tests**: Pure helper unit tests in `(phase 1) src/lib/genuary.test.ts` covering pre-fill insertion, idempotency, replacing an earlier `day-NN` tag, case-insensitive deduplication, enforcing the 10-tag ceiling without silent data loss, and UTC default day calculation across Dec 2026 / Jan 2027 / Feb 2027 boundaries.
- **Risk**:
  - Artists arriving with 9+ existing tags could silently lose `day-NN` if pushed past index 9. Mitigation: check available slots up front and require freeing slots before applying the preset.
  - Timezone confusion near `00:00 UTC` (artists in US timezones see "tomorrow" UTC at 4pm PST). Mitigation: label the day selector explicitly with `UTC` and show the active UTC date.
- **Estimate**: 0.75 day.

---

### 2. `/genuary` hub (live) (Must)

- **Approach**:
  - Upgrade `/genuary` from static coming-soon signage to a dynamic server-rendered hub (`export const dynamic = "force-dynamic"`) with Netlify CDN caching (`Netlify-CDN-Cache-Control: public, s-maxage=60, stale-while-revalidate=300, durable` in `next.config.ts`) so the page refreshes within ~60s of `00:00 UTC` while staying resilient under traffic spikes.
  - Render:
    1. Event header + today's prompt card (during Jan 1 to 31 UTC) with direct "Enter Day N in Studio" CTA.
    2. 31-day grid showing all 31 days:
       - **Future days** (`day > todayUtc`): day number and `"Revealed Jan N"` (no prompt text ever sent in HTML or RSC payload).
       - **Today & past days** (`day <= todayUtc`): prompt text, entry count (matching generators), entrant count (distinct confirmed creator wallets), daily draw winner badge when a result JSON exists, and weekly/finale jury pick badge when set.
       - Expanding or selecting a day (either inline disclosure or `/genuary?day=NN` / anchor section) renders the day's entry thumbnails reusing `src/components/generator/GeneratorCard.tsx` and `src/components/feed/AutoGrid.tsx` so cards match the main catalog.
    3. Display filtering: hide generators listed in `src/lib/blocklist.ts` from rendered cards while keeping on-chain counts honest (with a subtle footnote when any hidden generator is included in chain counts).
    4. Keep how-to-enter, rules, prizes (still respecting `showAmounts`), and credits accessible below the hub.
- **Files touched**:
  - Existing: `src/lib/tzkt.ts` (paginated generator listing so factories with >200 generators are never truncated), `src/lib/generator.ts`, `next.config.ts` (CDN cache header for `/genuary`)
  - Phase 1 modules: `(phase 1) src/lib/genuary.ts`, `(phase 1) src/app/genuary/page.tsx`
  - Planned new: `(new) src/lib/genuary-chain.ts`, `(new) src/components/genuary/DayGrid.tsx`, `(new) src/components/genuary/DayDetail.tsx`
- **Data source**:
  - Chain entries: Router -> deduplicated factories (`allFactories()` in `src/lib/router.ts`) -> paginated TzKT `/v1/contracts` + `fetchGeneratorMetas` + `fetchCreators` + `coversFor`, cached via `cacheWrap` in `src/lib/cache.ts` (60s fresh window, stale-on-error fallback).
  - Prompts: server-only prompt loader from Item #3.
  - Draw & jury results: committed JSON files loaded from Item #4 and Item #7.
- **Tests**: Unit tests for grouping generators by lowest `day-NN`, counting distinct confirmed creators across solo + collaborative generators, separating display-hidden blocklist entries from chain counts, and UTC day gating (verifying future prompts never enter serialized view models).
- **Risk**:
  - Cold TzKT fanout across >200 generators could slow SSR or hit TzKT rate limits. Mitigation: paginate factory queries cleanly, reuse existing `fetchLiveCatalog()` / `cacheWrap` shared cache (Upstash Redis + process L1), and fall back to `<ReadFailed />` cleanly on outage.
  - `fetchGenerators` and `fetchGeneratorsWithStorage` in `src/lib/tzkt.ts` currently stop at `limit: 200`. Mitigation: add pagination loops before Genuary launches.
- **Estimate**: 1.25 days.

---

### 3. Prompt source (Must)

- **Approach**:
  - Store all 31 prompts in a single server-only Netlify environment variable `GENUARY_PROMPTS_JSON` (never `NEXT_PUBLIC_`, never committed to git).
  - Format: JSON object mapping `"1"`..`"31"` (or `"01"`..`"31"`) to `{ "title": string, "credit"?: string }` or plain string prompt text.
  - Implement a server-only loader module (`import "server-only"` or runtime `typeof window` guard) that parses `process.env.GENUARY_PROMPTS_JSON`, validates day keys, and filters strictly to `day <= currentUtcDay(now)` before returning data to any page or component.
  - Before `2027-01-01T00:00:00Z`, `currentUtcDay` returns `0` so zero prompts are returned. After `2027-01-31T23:59:59Z`, all 31 prompts are returned.
  - Add an optional server-only rehearsal override `GENUARY_REHEARSAL_DATE` (unset in production, documented in `.env.example` alongside `GENUARY_PROMPTS_JSON` so `scripts/check-env.mjs` passes) for testing day rollovers on deploy previews and local builds during the Dec 21 to 27 rehearsal.
  - **Revalidation at 00:00 UTC**: Combined with Item #2's `dynamic = "force-dynamic"` + `Netlify-CDN-Cache-Control: public, s-maxage=60, stale-while-revalidate=300, durable`, the new day's prompt appears within 60 seconds of `00:00 UTC` with zero manual deploy. To guarantee strict midnight accuracy even inside a 60s window, `s-maxage` can be bounded or a lightweight route-level header can set `s-maxage = Math.min(60, secondsUntilUtcMidnight)`.
  - **Alternative considered**: Storing prompts in Netlify Blobs or a private GitHub Gist fetched server-side with a token. Rejected because it introduces an extra runtime network dependency and a new secret/service (conflicting with §6). A Netlify environment variable requires zero new services, supports updating prompts in the Netlify UI without a code commit, and guarantees unreleased prompts stay out of the public git repository.
- **Files touched**:
  - Existing: `.env.example` (document `GENUARY_PROMPTS_JSON` and optional `GENUARY_REHEARSAL_DATE` to satisfy `scripts/check-env.mjs`)
  - Planned new: `(new) src/lib/genuary-prompts.ts`, `(new) src/lib/genuary-prompts.test.ts`
- **Data source**: Server-only `process.env.GENUARY_PROMPTS_JSON` (JSON string configured in Netlify site environment).
- **Tests**: Unit tests verifying valid JSON parsing, malformed JSON degrading safely to empty prompts without crashing `/genuary`, strict UTC boundary filtering (`2026-12-31T23:59:59Z` -> 0 prompts; `2027-01-01T00:00:00Z` -> day 1 only; `2027-01-15T00:00:00Z` -> days 1..15; `2027-02-01T00:00:00Z` -> all 31), and zero leakage of future days.
- **Risk**:
  - Netlify UI edits to an environment variable require a rebuild/redeploy on Netlify for serverless functions to pick up the new value (Netlify snapshots env vars per deploy). Mitigation: document this clearly in runbook notes and update `GENUARY_PROMPTS_JSON` once the official prompt list arrives before Jan 1, triggering one Netlify redeploy; if a single prompt wording changes mid-month, one click "Trigger deploy" in Netlify swaps it with zero code change.
  - Accidental `NEXT_PUBLIC_` prefix would leak all 31 prompts into client bundles. Mitigation: enforce server-only naming and assert in tests that `GENUARY_PROMPTS_JSON` is never referenced in client components.
- **Estimate**: 0.5 day.

---

### 4. Draw script (Must)

- **Approach**:
  - Implement a standalone, zero-key draw script runnable by anyone with Node (`npx tsx` and zero wallet keys or private API tokens). See Gap #7 below regarding `.ts` vs `.mts` / `.mjs` naming and `biome.json`.
  - CLI interface:
    - `--day <1..31>` (required)
    - `--network <mainnet|shadownet>` (default `mainnet`)
    - `--router <KT1...>` (defaults to configured mainnet router or `NEXT_PUBLIC_ROUTER_ADDRESS` / `ALEA_ROUTER_ADDRESS`)
    - `--cutoff <ISO-8601>` (optional override; defaults to `Jan N+1 00:00:00Z`)
    - `--start <ISO-8601>` (optional override for rehearsal; defaults to `2027-01-01T00:00:00Z`)
    - `--results-dir <path>` (defaults to `docs/genuary/results`)
    - `--write` (writes `day-NN.json` and `day-NN.md`; without `--write`, dry-runs and prints to stdout only)
  - Execution pipeline:
    1. Query Router storage via TzKT to get deduplicated factory addresses.
    2. Paginate all generators originated by those factories that are sealed (`code_sealed === true`) at day `N`'s cutoff block and were sealed on or after `--start` (`2027-01-01T00:00:00Z`).
    3. Fetch each candidate generator's metadata `content` and confirmed creators (`collab.confirmed` or `[administrator]`) at day `N`'s cutoff block via TzKT historical big_map/storage queries.
    4. Filter with `parseGenuaryDay(tags) === N`, excluding any generator that already qualified at an earlier day's cutoff (first qualifying day only).
    5. Read prior `day-01.json`..`day-(N-1).json` from `--results-dir` to count existing draw wins per wallet.
    6. Read committed invited-artist config (`(new) docs/genuary/invited.json`, valid when empty `[]`) to find anchor-day exclusions for day `N`.
    7. Exclude wallets with `wins >= 2` (`reason: "max-wins"`) and invited artists on their anchor day (`reason: "invited-anchor-day"`).
    8. Sort eligible addresses ascending (`a < b ? -1 : a > b ? 1 : 0`).
    9. Query TzKT `/v1/blocks?timestamp.ge={cutoff}&sort.asc=level&limit=1` to obtain the first block with `timestamp >= cutoff` (fail clearly if the cutoff block has not been baked yet).
    10. Compute `sha256(seed + ":" + N)` (UTF-8, lowercase hex) and `BigInt("0x" + digest) % BigInt(eligible.length)` (or reserve result if `eligible.length === 0`).
    11. Print every input, exclusion, blocklist note, digest, index, and winner; when `--write` is passed, emit `day-NN.json` and a human-readable `day-NN.md` summary into `docs/genuary/results/`.
- **Files touched**:
  - Existing: `package.json` (add draw & draw test scripts), `biome.json` (if keeping `.ts` under `scripts/`)
  - Planned new: `(new) scripts/genuary-draw.ts` (or `.mts`), `(new) scripts/genuary-draw.test.ts`, `(new) docs/genuary/invited.json` (empty list initially), `(new) docs/genuary/results/README.md`
- **Data source**: Public TzKT REST API (`https://api.tzkt.io` on mainnet, `https://api.shadownet.tzkt.io` on shadownet) + committed prior result files in `docs/genuary/results/` + committed invited-artist config. No keys or credentials required.
- **Tests**: Deterministic unit tests with fixture chain data covering:
  - Sorting order and `BigInt` modulo arithmetic against precomputed SHA-256 test vectors
  - 2-win cap exclusion across prior days
  - Invited artist anchor-day exclusion (and eligibility on non-anchor days)
  - Empty eligible list -> reserve outcome
  - Multiple entries by one wallet on the same day -> counted once
  - Collaborative generator -> all confirmed creators entered, unconfirmed creators excluded
  - Blocklisted generator -> retained in counts with explicit `displayBlocked` note
  - Cutoff boundary (`timestamp < cutoff` included, `timestamp >= cutoff` excluded)
- **Risk**:
  - TzKT historical state vs current state if someone calls `set_metadata("content", ...)` or `accept_collaboration` after the cutoff (see Gap #1). Mitigation: query TzKT historical big_map / storage at the cutoff block level so rerunning the script months later reproduces the identical winner bit-for-bit.
  - Running the script before the cutoff block exists on chain. Mitigation: check `blocks.length === 1` and exit non-zero with a clear message.
- **Estimate**: 1.25 days.

---

### 5. Participation tracker (Should)

- **Approach**:
  - Derive participation per wallet entirely from the live Genuary chain index (Item #2), never stored in a database:
    - `daysEntered`: sorted array of distinct days (`1..31`) where the wallet is a confirmed creator of at least one valid entry.
    - `currentStreak`: consecutive entered days ending at today's UTC day (or yesterday's UTC day if today has not yet been entered during January, so a streak does not read as broken at `00:01 UTC` before the artist publishes today's piece).
    - `longestStreak`: maximum consecutive run across `daysEntered`.
  - On `/genuary`: add a compact lookup form accepting a Tezos address (`tz1`/`tz2`/`tz3`) or `.tez` domain. Resolve `.tez` forward via a server route querying the Tezos Domains mainnet registry contract on TzKT (no new third-party service and no CSP expansion). Display the 31-day mini stamp bar, total days entered, current streak, longest streak, and a link to `/wallet/[address]`.
  - On `/wallet/[address]` (`src/app/wallet/[address]/page.tsx`, which `/mine` redirects to): render a compact Genuary 2027 participation card whenever the wallet has at least one Genuary entry (hidden for wallets with zero entries so non-participants see no clutter).
- **Files touched**:
  - Existing: `src/app/wallet/[address]/page.tsx`, `src/lib/identity.ts`
  - Planned new: `(new) src/lib/genuary-streaks.ts`, `(new) src/components/genuary/ParticipationLookup.tsx`, `(new) src/components/genuary/ParticipationBadge.tsx`, `(new) src/app/api/genuary/resolve/route.ts`
- **Data source**: Derived on the fly from the Genuary chain index (`src/lib/tzkt.ts` + `src/lib/router.ts`); `.tez` forward resolution via Tezos Domains contract big_map read on TzKT.
- **Tests**: Unit tests for streak computation (empty, single day, non-consecutive days, active streak including today, active streak ending yesterday while today is open, streak broken after missing a full UTC day, post-January final streak).
- **Risk**:
  - `.tez` resolution edge cases (expired domains, subdomains like `name.hack.tez` vs top-level `name.tez`). Mitigation: support both Tezos Domains (`*.tez` via registry big_map) and `hack.tez` forward lookup via `NEXT_PUBLIC_HACKTEZ_API`, with clear "address not found" validation feedback.
- **Estimate**: 0.75 day.

---

### 6. Share card (Should)

- **Approach**:
  - Extend `src/components/ShareButtons.tsx` with an optional `suffix` (or `hashtags`) prop so hashtags appear after creator mentions (`Genuary 2027 · Day N · <prompt> by @artist #genuary #genuary27`) and respect TezCity's 500-character limit.
  - On `src/app/generator/[address]/page.tsx`, when `parseGenuaryDay(generator.tags)` returns a valid day `N` and day `N` is revealed (`N <= todayUtc`), pass the Genuary share preset (`Genuary 2027 · Day N · <prompt>`, generator URL, credited `artistHandles`, and `#genuary #genuary27`) to `MintView` -> `ShareButtons`.
  - Add a dedicated dynamic OG image route (`(new) src/app/api/genuary/og/[address]/route.tsx` or `(new) src/app/genuary/og/[address]/route.tsx`) using `ImageResponse` (satori) that composites the generator's cover image with a `"Genuary 2027 · Day N"` badge and generator title. In `generateMetadata` of `src/app/generator/[address]/page.tsx`, point `openGraph.images` and `twitter.images` to this route ONLY when the generator is a valid Genuary entry (leaving all other generators unchanged).
- **Files touched**:
  - Existing: `src/components/ShareButtons.tsx`, `src/app/generator/[address]/page.tsx`, `src/components/generator/MintView.tsx`
  - Planned new: `(new) src/app/api/genuary/og/[address]/route.tsx`, `(new) src/lib/genuary-share.test.ts`
- **Data source**: Generator metadata (`fetchGenerator`), cover image via `/api/img` / IPFS gateway (fetched server-side and inlined as base64 for satori, with graceful fallback to the generator's cover URL or Aleatory mark on fetch error), revealed prompt for day `N` from Item #3.
- **Tests**: Unit tests verifying share text formatting with solo creator, multi-creator collaboration, no handles, long prompt truncation for TezCity's 500-char limit, and OG image route fallback when a generator has no cover.
- **Risk**:
  - Fetching an arbitrary IPFS cover image inside a serverless OG image route can time out on social crawlers (X/Discord/Bluesky have strict 2 to 5s fetch timeouts). Mitigation: enforce a 2.5s timeout on cover fetch, proxy through the fastest configured gateway (`NEXT_PUBLIC_IPFS_GATEWAY`), cache aggressively (`Cache-Control: public, max-age=3600, s-maxage=86400`), and fall back immediately to a clean text + logo Genuary day card if the cover fetch times out.
- **Estimate**: 0.75 day.

---

### 7. Jury picks and results display (Must)

- **Approach**:
  - Define strict TypeScript schemas and JSON validation for:
    - Daily draw results: committed files `day-01.json`..`day-31.json` in `docs/genuary/results/` (written by Item #4).
    - Weekly and finale jury picks: committed file `jury.json` in `docs/genuary/results/` holding `{ weekly: JuryPick[], finale: JuryPick[] }`, where each entry carries `id`, `label` (for example `"Week 1"`, `"1st Place"`), `wallet`, `generator`, `note`, `prize` (optional/gated by `showAmounts`), and optional `day` + `payoutOpHash`.
  - Load both daily results and `jury.json` server-side from disk (`node:fs`) in a pure results loader module, validating entries defensively so a partially populated or empty `jury.json` renders cleanly without breaking `/genuary`.
  - Render on `/genuary`:
    - Daily draw winners inline on each day's card and detail view, linking to the winning wallet (`/wallet/[address]`), the public verification summary (`docs/genuary/results/day-NN.md` on GitHub), and TzKT block hash.
    - Dedicated "Jury picks & finale awards" section displaying weekly picks and finale awards with generator thumbnail/link, credited wallet (`AccountLink`), jury note, and prize (when `showAmounts` is enabled).
- **Files touched**:
  - Phase 1 modules: `(phase 1) src/app/genuary/page.tsx`, `(phase 1) src/lib/genuary.ts`
  - Planned new: `(new) docs/genuary/results/jury.json` (initialized empty `{ "weekly": [], "finale": [] }`), `(new) src/lib/genuary-results.ts`, `(new) src/lib/genuary-results.test.ts`, `(new) src/components/genuary/ResultsSection.tsx`
- **Data source**: Committed JSON files in `docs/genuary/results/` read server-side from the repo checkout; generator names/covers resolved via existing `src/lib/generator.ts` / `src/lib/tzkt.ts`.
- **Tests**: Schema validation tests in `(new) src/lib/genuary-results.test.ts` (empty files, partial weeks, valid weekly/finale entries, invalid addresses rejected, prize amount visibility flag respected).
- **Risk**:
  - Next.js serverless packaging on Netlify might omit `docs/genuary/results/*.json` from the function bundle if loaded with dynamic `fs.readFileSync(path.join(...))` without `outputFileTracingIncludes` (or static imports). Mitigation: verify `next build` + Netlify trace includes `docs/genuary/results/**` (or configure `outputFileTracingIncludes` in `next.config.ts`), and test against a real `next build && next start` locally.
- **Estimate**: 0.75 day.

---

## Sequencing and PR plan

1. **PR A (Must, Item #3)**: Server-only prompt loader (`GENUARY_PROMPTS_JSON`) + `.env.example` + tests.
2. **PR B (Must, Item #4)**: Standalone draw script + `(new) docs/genuary/invited.json` + `docs/genuary/results/` scaffold + tests.
3. **PR C (Must, Item #7)**: Results loader + `jury.json` schema + tests.
4. **PR D (Must, Item #2 + #7 UI)**: Paginated TzKT generator fetch + live `/genuary` 31-day hub displaying prompts, chain counts, entry cards, draw winners, and jury picks.
5. **PR E (Must, Item #1)**: Studio Genuary pre-fill (from `/genuary` day cards and Studio UI) + pre-publish permanence warning + tests.
6. **PR F (Should, Item #5)**: Participation tracker on `/genuary` (address / `.tez` lookup) and `/wallet/[address]`.
7. **PR G (Should, Item #6)**: Genuary `ShareButtons` preset + per-generator Genuary OG image route.

---

## Brief gaps, conflicts, and recommendations

Inspecting the contracts, indexer client, and site configuration surfaced the following gaps and conflicts between the brief and the live codebase:

1. **Tag edits via `set_metadata("content", ...)` (`contract/aleatory.py`)**
   - *Finding*: `AleatoryCollection.set_metadata(key, value)` refuses only `aleatory:libraries`, `aleatory:params`, and `aleatory:nameTrait`, so an artist can edit `metadata["content"]` after publishing.
   - *Decision*: Keep the contract unchanged and count entries from chain history at each day's cutoff block (`Jan N+1 00:00 UTC`). A generator qualifies for day `N` only if at day `N`'s cutoff block it is sealed, was sealed on or after `2027-01-01T00:00:00Z`, and carries `genuary27` + `day-NN`. Each generator counts for one day only (the first day whose cutoff it qualified at), and edits after a cutoff never change past entries or results. Documented in [tags.md](tags.md).

2. **`src/lib/blocklist.ts` currently blocks generators and providers, with no wallet list**
   - *Finding*: The brief states: *"Respect `src/lib/blocklist.ts` for display only. Never exclude a blocklisted wallet from the counts silently: note it in the draw output."* Today `src/lib/blocklist.ts` defines `BLOCKED_GENERATORS` (`KT1...`) and `BLOCKED_PROVIDERS`, with no wallet blocklist.
   - *Recommendation*: Keep `src/lib/blocklist.ts` display-only. Hide blocked generators from rendered cards on `/genuary`, keep all valid on-chain entries in counts and draws, and flag any entry whose generator is in `BLOCKED_GENERATORS` with `displayBlocked: true` in the draw JSON and markdown output. Confirm whether a separate `BLOCKED_WALLETS` set is wanted or generator-level display hiding is sufficient.

3. **`/mine` redirects immediately to `/wallet/[address]`**
   - *Finding*: `src/app/mine/page.tsx` does not render wallet content; it redirects connected wallets to `/wallet/[address]`.
   - *Recommendation*: Render the participation tracker on `/wallet/[address]` (`src/app/wallet/[address]/page.tsx`) whenever a wallet has at least one Genuary entry. That covers `/mine` automatically and makes participation visible on every participant's wallet page.

4. **`.tez` forward lookup does not exist in `src/lib/identity.ts` yet, and CSP blocks direct browser calls to `api.tezos.domains`**
   - *Finding*: `src/lib/identity.ts` resolves `address -> name` only. `next.config.ts` does not allow `api.tezos.domains` in `connect-src`.
   - *Recommendation*: Add a server-side forward lookup endpoint querying Tezos Domains' on-chain registry big_map via TzKT (`api.tzkt.io`) plus `hacktez.com`. That adds zero new third-party services and keeps CSP unchanged.

5. **Paused and unsealed generators**
   - *Finding*: `DeployForm` defaults `startPaused = true`, while `fetchLiveCatalog` hides both paused and unsealed (`code_sealed === false`) generators.
   - *Recommendation*: Require `code_sealed === true` (an unsealed chunked upload has incomplete code and cannot mint), and count sealed generators regardless of `paused` status (an artist may pause after selling out or inspect briefly before opening). Please confirm this rule before Phase 3.

6. **Collaborator confirmation timing (`collab.confirmed`)**
   - *Finding*: Collaborators named at deploy only enter `collab.confirmed` after calling `accept_collaboration`.
   - *Recommendation*: Read `collab.confirmed` as of the day's draw cutoff block so late confirmations after the cutoff cannot alter past draws.

7. **`fetchGenerators` and `fetchGeneratorsWithStorage` in `src/lib/tzkt.ts` stop at 200 generators**
   - *Finding*: Both queries hardcode `limit: 200` with no pagination loop. A month of Genuary entries on mainnet can easily push factory totals past 200.
   - *Recommendation*: Add offset pagination to `fetchGenerators` and avoid `includeStorage=true` when scanning for Genuary tags (fetching storage in bulk downloads every generator's HTML source bytes).

8. **Script extension and Biome formatting (`(new) scripts/genuary-draw.ts` vs `.mts` / Node version)**
   - *Finding*: `biome.json` includes `scripts/**/*.mts` and `scripts/**/*.mjs` (all existing TypeScript scripts in `scripts/` use `.mts`). Also `package.json` declares `engines.node >= 20.9`; plain `node scripts/genuary-draw.ts` requires Node 22.6+, whereas `npx tsx scripts/genuary-draw.ts` (or a zero-dependency `.mjs` script) runs on Node 20.9+.
   - *Recommendation*: Either add `"scripts/**/*.ts"` to `biome.json` and document `npx tsx scripts/genuary-draw.ts` (plus `node` on Node 22.6+), or ship `(new) scripts/genuary-draw.mjs` so anyone on Node 20+ can run `node scripts/genuary-draw.mjs` with zero `npm install`. Recommend `.mjs` for maximum stranger verifiability (zero dependencies, zero build step) unless TypeScript type-sharing with `(phase 1) src/lib/genuary.ts` is preferred.

9. **Draw formula edge cases (`N` padding, `seed` encoding, `sha256` format)**
   - *Finding*: Step 5 writes `BigInt('0x' + sha256(seed + ':' + N)) % count` without explicitly stating whether `N` is `"1"` or `"01"`.
   - *Recommendation*: Documented in [draw.md](draw.md) as unpadded base-10 `N` (`"1"`..`"31"`), UTF-8 `seed + ":" + N`, lowercase 64-char hex SHA-256, and `% BigInt(count)`. Confirm unpadded `N` is what you intend before artists/verifiers lock against [draw.md](draw.md).

10. **Per-generator OG image vs existing cover metadata**
    - *Finding*: `src/app/generator/[address]/page.tsx` sets `openGraph.images` explicitly in `generateMetadata`, which overrides a sibling `opengraph-image.tsx` file and applies to all generators.
    - *Recommendation*: Keep non-Genuary generators untouched and point `openGraph.images` / `twitter.images` to a dedicated Genuary OG route handler only when `parseGenuaryDay(generator.tags)` matches.

11. **`ShareButtons` text order with hashtags**
    - *Finding*: `src/components/ShareButtons.tsx` appends `by @handle` at the end of `text`, which would place creator tags after `#genuary #genuary27`.
    - *Recommendation*: Add an optional `hashtags` / `suffix` prop to `ShareButtons` so posts read `Genuary 2027 · Day N · <prompt> by @handle #genuary #genuary27`.

12. **Repo convention notes (`AGENTS.md` and `README.md`)**
    - `scripts/check-env.mjs` enforces that every `process.env.*` read is documented in `.env.example`; Phase 3 will document `GENUARY_PROMPTS_JSON` (and any rehearsal date env var) there.
    - `README.md` currently notes that Aleatory is on shadownet and not on mainnet yet; that copy can be updated separately when mainnet launches.

---

## Decisions needed from Joe before Phase 3

- [ ] **Approve this plan** (and confirm priority/cuts if timeline tightens before Dec 20).
- [ ] **Confirm draw & entry rules**:
  - ~~Origination window (`>= 2027-01-01T00:00:00Z`) and reading tags/creators at cutoff block to prevent retroactive `set_metadata` edits~~ (decided: sealed on or after `2027-01-01T00:00:00Z`, read at cutoff block, first qualifying day only; documented in [tags.md](tags.md)).
  - Sealed required, paused allowed for entry counting.
  - Unpadded `N` (`"1"`..`"31"`) in `sha256(seed + ':' + N)`.
  - Draw script format: zero-install `.mjs` (runs with plain `node` on Node 20+) or `(new) scripts/genuary-draw.ts` (runs via `npx tsx` / Node 22.6+).
  - Generator-only display blocklist vs adding a wallet blocklist.
- [ ] **Event configuration values** (can stay placeholders until ready):
  - When prize amounts may be flipped public (`showAmounts: true`).
  - Public payout wallet address (`payoutWallet`).
  - Jury names and invited-artist wallet addresses + anchor days (`invited.json`).
  - Official Genuary 2027 prompt list (or fallback list) to populate `GENUARY_PROMPTS_JSON` in Netlify.
  - Any changes to Art on Tezos credit copy or links.
