# ALEATORY-001

The interface. Conform to this and your generator is rendered by any
provider, traded on any Aleatory market, and indexed by anything that reads
this document.

Our contracts are a reference implementation. This is the thing to build
against.

---

## 1. What a generator is

A standard FA2 (TZIP-012) contract holding one artwork's source and its edition.
Beyond FA2 it exposes one entrypoint and one view, emits two events, and
follows one rule about token metadata.

Declare conformance in TZIP-016 contract metadata so an indexer can find you:

```json
{
  "name": "Your generator",
  "interfaces": ["TZIP-012", "TZIP-016", "ALEATORY-001"]
}
```

### `mint`

The collector-facing primary sale. Payable, callable by anyone, and it
creates the token in the caller's own operation.

```
mint :: bytes -> unit
```

The argument is the collector's parameters as canonical JSON, or empty when
the generator declares none (§8 of [params.md](params.md)). The amount must
cover the price and the render gas together.

It is called `mint` because it mints. `buy` is the marketplace verb, for a
token that already exists, and a generator that names its creation path
`buy` will be read wrong by everyone who has used any other Tezos contract.

### The source

Five fields. `code` is written until it is sealed and never after; the rest
have no setter anywhere:

| field | meaning |
|---|---|
| `code` | the source itself, a self-contained HTML document, as `bytes` |
| `code_encoding` | `identity` or `gzip` |
| `code_hash` | **SHA-256** of the DECODED source, raw, as `bytes` |
| `code_uri` | `ipfs://` pointer, when the source is not in storage |
| `code_sealed` | whether `code` is complete |

**Never both `code` and `code_uri`.** The source belongs in
storage: a typical one is well under 10KB, which is about half a dollar of
storage burn paid once by the artist, and a pointer costs less while being
worth less. A gateway's content policy can change and the art stops resolving.

A protocol operation is capped at 32,768 bytes. Storage is not, so source
larger than one operation is deployed empty and built up with `append_code`,
then closed with `seal_code`. `append_code` takes the offset it expects to be
writing at and refuses anything else, because a sender cannot know whether an
operation still in flight has landed, and a chunk applied twice cannot be taken
back. Nothing mints before it is sealed and nothing
writes it after. `gzip` buys roughly 2.5x and fits most generators in one.

`code_uri` is for source an artist would rather not pay to store at all. It is
the weaker option: a gateway's content policy can change and the art stops
resolving, which is why the hash matters more there than anywhere.

The hash covers the decoded source either way, so it verifies what actually
runs. For a pointer it is the only defence against a gateway handing back
something other than what was published.

### Declared libraries

"Self-contained" means the document carries everything it needs **except** the
libraries it declares. A document declares one with a meta tag:

```html
<meta name="alea:library" content="p5@1.5.0">
```

`content` is `package@version`, optionally followed by `/path/to/file.js`.
Without a path, the package's own default browser build is meant. One tag per
library, and they load in the order they appear. A renderer inlines them ahead
of the artist's code.

**Any package on a public registry may be declared.** There is no approved
list, and a conforming renderer needs no knowledge of a library in advance:
the record carries everything required to fetch it and to decide whether what
arrived is right.

The generator repeats the declaration in its metadata, under
`aleatory:libraries`, so a renderer can resolve a piece without parsing the
source first. **It is written at origination and a conforming generator does not
let it be edited afterwards**: a renderer is told below to trust this record
absolutely, so a record that can change is one that can change what an
already-minted piece executes.

```json
[{ "id": "p5", "version": "1.5.0", "path": "lib/p5.min.js", "hash": "16f48a…" }]
```

| field | meaning |
|---|---|
| `id` | package name on npm |
| `version` | exact, never a range |
| `path` | file inside the published package |
| `hash` | **blake2b-256** of that file's bytes, hex |

`id`, `version` and `path` make the library resolvable from npm or any mirror
of it. `hash` decides whether what came back is usable.

**A renderer must verify the hash and must refuse to draw if it cannot.** A
sketch rendered without the library it asked for produces a blank frame, and
publishing that as the piece is worse than publishing nothing.

**Nobody is the authority for what a library is.** The declaration points at a
public registry, and the registry publishes its own integrity digest for the
package, so anyone can check a recorded hash against a source that has no
relationship to the platform the piece was minted on. Cache by hash, never by
`id@version`: a document declaring `p5@1.5.0` with different bytes must be
able to harm only itself.

A library that is not on a public registry has no independent authority behind
it, so it belongs inside the document.

### Everyone paid at origination must be payable

**A front end that originates a generator must check that every address it
writes into a payout map can receive tez, before the generator exists.** That
is the royalty map, and any map the generator divides its mint price between.

A sale pays each share in the same operation. The marketplace only sends to
an address that can take a plain transfer: an implicit account always can,
and a contract only through a `default` entrypoint of type unit. A share it
cannot deliver is skipped and goes to the seller, so one bad address never
makes a generator unsellable. `royalties` has no setter, so a skipped
recipient forfeits that share on every sale, forever. A contract that
accepts the transfer and then fails while handling it still reverts the
sale.

A mint-price split is the same rule with a shorter fuse: the payout runs
inside `mint`, so a recipient that accepts a transfer and then fails takes
every mint of that edition with it, not every resale. Our own collection
probes each recipient first and routes an undeliverable share to the
administrator, which keeps the edition minting; what it cannot do is make
that address receive the money.

An implicit account, `tz1`, `tz2`, `tz3` or `tz4`, cannot refuse and needs no
check. An originated account, `KT1`, can, so ask it by simulating a transfer
(`run_operation` against a node): listing its entrypoints would miss a
`default` of the wrong type, and one that fails when it runs. A split
contract passes this, which is why naming one as a recipient has always
worked.

The marketplace enforces the part it can, which is not reverting. What it
cannot do is pay an address that will not take the money, or change the map
afterwards, so the obligation to catch a bad address while it is still
correctable sits with whoever writes it down.

### Say where the source is

**A piece's document must point at its own source.**

`aleaCodeHash` says whether bytes you already have are the right ones. It
does not say where to get them. A reader holding only the document had to
know an implementation's storage layout to find a generator sitting on chain,
and a tool inspecting the token's `artifactUri`, `displayUri` and
`thumbnailUri` saw three pointers to a PNG and concluded the art was off
chain. It was not; it was in the contract the token belongs to, unreferenced.

```json
"aleaCode": "art.code",
"aleaCodeEncoding": "gzip",
"aleaCodeHash": "6bb556…"
```

A storage path is resolved against the token's own contract. A generator past
the operation cap carries its `ipfs://` pointer here instead, which is the
only case where the source is not on chain at all.

A path and not a `tezos-storage:` URI: that scheme resolves against a
contract's `metadata` big_map rather than an arbitrary storage path, and a URI
that looks standard while meaning something else is worse than a field that is
plainly one implementation's.

### Attribution

**A generator's documents name who made it, in `creators`.**

An array of addresses, which is the TZIP-21 field and the shape objkt and
Teia already read. One entry is the ordinary case. More than one is a
collaboration, and a reader must not assume the first is the only one, or
that the generator's administrator is among them at all: who administers a
collection and who made the work are separate questions, and a conforming
collection may answer them differently.

This is additive. Every generator originated before this was written already
emits a one-element `creators`, and stays conforming.

How a generator decides that list is its own business. Ours keeps a
collaborator set in storage and credits the members who have acknowledged
being named (see §10), so a deployer cannot attach somebody else's name to
their work. Nothing here requires that mechanism, only the field.

This section specifies the mechanism. [libraries.md](libraries.md) is the same
thing for the person writing a generator.

---

## 2. Token metadata

`token_info[""]` holds an `ipfs://` pointer to a JSON document, which is the
ordinary Tezos arrangement.

**Every token mints carrying the same document**, the generator's pending
document. A provider replaces it, once, with that piece's own.

**A piece needs rendering when its `token_info[""]` still equals the
generator's pending document.** That single comparison is the whole work
queue. It covers new mints, pieces missed while a provider was down, and
pieces inherited when an artist switches provider, and it requires no state on
the provider's side.

Expose the pending document so a provider can make that comparison. Ours is
`storage.art.pending_metadata`, as bytes.

---

## 3. Events

Two, both required.

### `mint`

Emitted when a piece is sold and minted.

| field | type | meaning |
|---|---|---|
| `token_id` | nat | the piece |
| `buyer` | address | who owns it |
| `params` | bytes | canonical JSON of the collector's parameters, empty when none |
| `paid` | mutez | total paid |
| `render_gas` | mutez | the provider's share of that total |

**The hash of this operation is the piece's seed.** Nothing else defines it.
A renderer derives the seed from the operation hash, and so does anyone
checking the result.

### `set_provider`

Emitted when a generator chooses or changes its render provider.

| field | type | meaning |
|---|---|---|
| `provider` | address | the provider contract |
| `agent` | address | the key that will publish metadata |
| `render_gas` | mutez | the provider's price when they were chosen |

A provider watches for its own address here to learn which generators it
serves.

**Render gas is asked for, not remembered.** A mint reads the provider's
`get_render_gas` view and pays what it answers, so a provider changing their
price reaches every generator at once. The price in this event is what they
charged when they were chosen, not what the next mint will cost.

---

## 4. Publishing metadata

One entrypoint, callable by an authorised writer:

```
set_token_metadata(token_id: nat, metadata_uri: bytes)
```

Rules a conforming generator enforces:

- Rewritable by an authorised writer. Refusing a second write means a publish
  whose confirmation was missed can never be corrected or retried, and the
  writer is already trusted with the whole document.
- The URI cannot equal the pending document, which would leave the piece
  looking unrendered forever.
- Authorisation is the generator's business. Ours accepts the provider's
  current agent, an address the artist authorised directly, or one our
  resolver vouches for while the artist trusts it.

---

## 5. Being a provider

A provider is any contract exposing three views:

```
get_render_gas() -> mutez     price per piece
get_agent()      -> address   the key that calls set_token_metadata
get_operator()   -> address   who may deregister it
```

That is the entire membership test. Deploy one, list it in the registry for
free, and set your own price.

The third is asked at registration, not only at deregistration, so that an
entry nobody could ever remove cannot be created. A contract answering the
first two would otherwise list itself and stay listed for good, because
deregistering has nothing to ask about who is allowed to do it.

The contract has to be able to receive tez, since a generator pays it on
every mint.

Advertise a push endpoint in your TZIP-016 metadata if you want mint UIs to
notify you directly. Polling the chain works without it, and finds the same
pieces, so the endpoint buys latency and nothing else.

**A push carries no authentication and cannot.** A UI calling you holds none
of your secrets, and any UI may call any provider, so a credential would mean
an endpoint that worked for one caller and refused the rest.

Treat it as a shoulder tap from a stranger. Let it do no more than bring
forward the moment you next read the chain, and make ignoring it free: the
queue is a comparison against chain state, so a caller who reaches you should
be unable to make you render, publish or spend, and a caller you never hear
from costs you one polling interval.

---

## 6. Royalties

The objkt convention, in the metadata document:

```json
"royalties": { "decimals": 4, "shares": { "tz1...": 1250 } }
```

Shares are absolute fractions of the sale price. `decimals: 4` means 1250 is
12.5% of the sale.

**Also expose them on chain**, because a marketplace contract cannot read
IPFS:

```
get_royalties() -> map(address, nat)   basis points of the sale price
```

A marketplace that pays artists reads this view. Without it, a seller could
list a piece with the royalties zeroed out.

### Collaborations, in our collection

Not part of this interface: nothing a renderer or a marketplace does changes
because a generator has two artists on it. Recorded here because the
reference implementation has a shape worth copying, and §1 requires its
payout addresses to be checked like any others.

```
storage.collab.shares       map(address, nat)   basis points of the mint price, summing to 10000
storage.collab.creditable   set(address)        which of them are named as co-authors
storage.collab.confirmed    set(address)        which co-authors have accepted
storage.template_version    nat                 2 for a collection with the above, absent means 1

accept_collaboration()                          callable only from `creditable`
```

Who made it and who the money goes to are separate questions, answered
separately, because they come apart in practice. A studio, a fund or a
developer takes a share of each mint without having made the work. An artist
waives their share of the mint and keeps royalties, or the reverse.

So neither list constrains the other. `creditable` is who the artist says
made it, and somebody in it with no share took no payment. Somebody in
`shares` and not in `creditable` is taking a cut and cannot put themselves in
`creators`. The one requirement is that the deployer is in `creditable`,
because they are confirmed from the moment the generator exists.

`shares` is capped at 50 recipients. Not a limit on how many people may share
a mint: the payout walks that map inside every `mint` against a per-operation
gas ceiling, and the map has no setter, so a map long enough to exhaust the
gas is an edition nobody can ever mint from. `creditable` has no cap, because
nothing iterates it on a paying path.

`shares` is written at origination and has no setter, same as `royalties`.
`mint` divides the price between them in the collector's own operation,
probing each recipient and routing what it cannot deliver, plus the rounding
remainder, to the administrator; the collection holds no balance when it
returns. At most fifty recipients, because that loop's gas is paid by every
collector for the life of the edition.

`confirmed` governs credit and nothing else. A co-author is paid from the
first mint whether they have called `accept_collaboration` or not, and the
`creators` of each piece published afterwards names whoever has. The two-step
exists so a deployer cannot put a well-known artist's name on their own
generator by writing them a share they never asked for, and it is the same
shape as `propose_admin`/`accept_admin`.

So credit takes both: the artist naming somebody in `creditable`, and that
person accepting. Neither side can do it alone.

Administration is unchanged: `administrator` is still one address holding
every authority a generator has, and a group wanting joint control transfers
it to a contract that provides that.

---

## 7. The render harness

A generator receives its seed and parameters from globals installed before its
first line runs:

```js
$alea.seed              // the mint operation hash
$alea.random()          // seeded stream, deterministic
$alea.rand()            // the same function, shorter
$alea.randInt(lo, hi)   // inclusive
$alea.randBetween(lo, hi)
$alea.pick(array)
$alea.chance(p)
$alea.params            // resolved parameter values
$alea.param(name, fallback)
$alea.features(object)  // traits, indexed and shown to collectors
$alea.ready()           // signal the capture point
```

Everything above `params` draws from one seeded stream, so calling any of them
advances it. `random` and `rand` are the same function under two names.

`$alea` is the entire surface. A conforming renderer installs that and
nothing else: aliases for other platforms are not part of this interface, and a
generator written for one is not an Aleatory piece.

`$alea` is the global. Code that uses it usually binds it first, which is why
the templates read `alea.ready()` rather than `$alea.ready()`:

```js
var alea = window.$alea;      // vanilla, svg and p5 templates do this
```

A custom-runtime piece receives it as an argument instead, since the harness
calls its lifecycle:

```js
window.ALEA_MAIN = { render: function (alea) { /* ... */ alea.ready(); } };
```

Same object either way. The name with the dollar is the one that exists
without you making it.

### PRNG construction

The seeded stream uses `xmur3` for string hashing and `sfc32` for 32-bit pseudo-random numbers:

```js
function xmur3(str) {
  var h = 1779033703 ^ str.length;
  for (var i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return function () {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function sfc32(a, b, c, d) {
  return function () {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    var t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

var s = xmur3(String(seed));
var rand = sfc32(s(), s(), s(), s());
```

Two rules govern the PRNG:

1. **Zero warmups.** The stream is ready immediately after seeding `sfc32`. Discarding initial numbers (such as running a 16-step warmup loop) shifts the stream and produces a different artwork.
2. **String seed.** The seed is the base58 mint operation hash. Parsing it as hex or integer (`parseInt(seed, 16)`) yields `NaN`, which coerces to `0` and draws identical outputs across every token.

The helper methods derive directly from `rand()`:

```js
$alea.randInt = function (lo, hi) { return Math.floor(rand() * (hi - lo + 1)) + lo; };
$alea.randBetween = function (lo, hi) { return lo + rand() * (hi - lo); };
$alea.pick = function (arr) { return arr[Math.floor(rand() * arr.length)]; };
$alea.chance = function (p) { return rand() < p; };
```

Two substitutions make a render reproducible, and any conforming renderer
installs both. Artist code runs afterwards and can undo them, so a generator
that varies will vary: a provider renders once, and that render is the piece.

- `Math.random` is replaced by the seeded stream.
- The clock is frozen for static captures. `Date.now()` and `performance.now()`
  return 0, so a piece that reads the date renders the same way in any year.
  Generators must not evaluate system time or timestamps during initial setup or
  attribute declaration.

Network access is blocked for the duration.

The canonical execution environment uses a square viewport of 1000 by 1000
pixels with a device pixel ratio of 1 (`devicePixelRatio = 1`). A base style
resets margins and sets display:

```css
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #000;
}
canvas { display: block; }
svg { display: block; width: 100%; height: 100%; }
```

Parameters are specified in [params.md](params.md).

### What conformance actually requires

Three things, all mechanical, and nothing else. No restriction on technique,
library, medium, or how the document was authored.

1. **Self-contained.** Nothing fetched while rendering. Declared libraries are
   supplied by the renderer before the piece runs, so they are not a fetch.
2. **Deterministic.** One seed, one capture. Run the piece twice from a clean
   frame and the captures agree.
3. **Signals its capture point** by calling `$alea.ready()`.

What happens after the capture is the artist's business. A piece that responds
to a mouse forever still has exactly one canonical image, and that image is
what goes on chain.

---

## 8. Reading it all back

Everything a front end needs, from public chain data:

| Question | Query |
|---|---|
| Which generators came from a factory | contracts where `creator` is the factory |
| Which generators a provider serves | `set_provider` events naming its address |
| Which pieces need rendering | tokens whose `token_info[""]` is the pending document |
| A piece's seed | the hash of the `mint` operation that created it |
| A piece's parameters | the `params` field of that same event |
| Who to pay on a sale | `get_royalties()` on the generator |
| Who made a generator | `creators` in any of its pieces' documents |
| Where a piece's source is | `aleaCode` in its document, with `aleaCodeEncoding` |
| Which template a collection is | `template_version` in its storage, absent meaning 1 |
| Every marketplace there has been | the router's storage history, `marketplace` at each state |

No index held by anyone is required for any of it.

### Indexing recipes

To resolve a piece's seed and parameters across indexers and TzKT:

1. **Published metadata.** Read `aleaSeed` and `aleaParams` directly from the
   token's metadata document (`token_info[""]`). When present, this is the
   canonical record written by the render provider.
2. **On-chain mint transfer.** When metadata is pending or an indexer omits
   custom metadata fields, query the mint transfer via TzKT:
   `GET /v1/tokens/transfers?token.contract=<address>&token.tokenId=<id>&from.null=true&limit=1`
   Take `transactionId` and fetch the transaction:
   `GET /v1/operations/transactions?id=<transactionId>&limit=1`
   The transaction `hash` is the piece's seed. The `parameter.value` holds the
   collector's chosen parameter bytes, decoded as canonical JSON.
3. **Refuse synthetic fallbacks.** Do not substitute synthetic seeds (such as
   `0x${tokenId}`). A piece rendered from a synthetic seed is not the minted piece.

---

## 9. Building a renderer

A renderer turns a minted piece into an image and writes that image to the
token. Nothing here is privileged: the only step needing permission is the
last, and the generator decides who has it.

**1. Find the work.** A piece needs rendering when its `token_info[""]` still
equals the generator's `art.pending_metadata`. One comparison, and it covers
new mints, pieces missed while you were down, and pieces inherited from a
provider an artist switched away from. It needs no state of your own.

**2. Read the source.** From the generator's storage: `art.code`, decoded
per `art.code_encoding`, which is `identity` or `gzip`. Size does not change
this: source larger than one operation was appended a chunk at a time and is in
`art.code` like any other. Only a generator published as a pointer has
`art.code_uri` set and `art.code` empty. Check the bytes against
`art.code_hash`, which is SHA-256 of the decoded source.

**3. Resolve declared libraries.** Read `aleatory:libraries` from the
generator's metadata. Fetch each by its coordinates from any mirror, check
blake2b-256 against the recorded `hash`, and inline them ahead of the artist's
code. **If a library will not resolve, do not draw.** A p5 sketch rendered
without p5 is a blank frame, and writing that to a token is worse than writing
nothing.

**4. Install `$alea`** with the seed set to the hash of the `mint` operation
that created the token, and `params` from that operation's `params` field. The
whole surface is in §7 and a renderer installs all of it.

**5. Make it reproducible.** Replace `Math.random` with the seeded stream and
freeze `Date` and `performance.now`. Block the network for the duration. These
are not optional: they are what makes two renders of one seed agree.

**6. Capture when the piece says so**, on `$alea.ready()`. A generator cannot
be trusted to always reach that call — a bug, an infinite loop before it, a
piece that simply forgot — and a renderer waiting forever on one is a stuck
queue, so a bounded ceiling that captures whatever is on screen rather than
hanging is conforming; a renderer taking this path should make that fact
available to whoever is watching it run, the way `isolate/index.html` and
`provider/render.mts` both do with an `autoCaptured` flag. What is not
conforming is capturing *routinely* on a timer instead of the signal, or a
ceiling short enough that a legitimately slow piece hits it regularly. Both
of ours use 20s.

**7. Publish** with `set_token_metadata` on the generator. You may call it if
the generator names you: its `render.provider_agent`, an address in
`render.local_writers`, or a key the resolver vouches for while
`render.trust_resolver` is set. It is a plain write rather than write-once, so
a piece rendered wrongly can be rendered again.

Rebuilding a piece produces the same bytes. The seed is fixed, the parameters
are in the operation, and the generator cannot change, so a retry is the same
answer rather than a second opinion.

## 10. Building a viewer

A viewer is steps 2 through 6 without step 7, and it needs nobody's
permission at all.

Read the source and its libraries as a renderer does, install
`$alea` with the same seed and parameters, make the same substitutions, and
show the result live instead of capturing it.

**Resolve declared libraries before execution.** Standard `iframe` elements do
not resolve `<meta name="alea:library">` tags natively. A viewer parses every
`<meta name="alea:library" content="...">` declaration, fetches the specified
script from npm or a mirror, verifies its blake2b-256 digest against the
collection metadata, and inlines it ahead of the generator source.
Scripts inject in order: the CSP meta tag, the style reset, the `$alea`
harness script (with the `Math.random` override), the resolved library scripts,
and the generator document.

**One substitution is a renderer's and not a viewer's: the clock.** A renderer
freezes it because two captures of one seed have to agree. A piece that animates
reads the clock to know how far through it is, so a viewer that freezes it
shows the first frame and calls it the work. Let the clock run and keep the
seeded stream, and what varies is the motion rather than the composition. A
viewer that also captures, for a cover or a determinism check, freezes it for
that and says so.

**Run it in an origin of its own.** Artist code is untrusted and it executes in
your visitors' browsers. Same-origin gives it reach into wallet state and
session storage, so serve artwork from a separate host in a sandboxed frame
whose policy forbids the network outright. That restriction should be the
browser's, not your care: a piece that cannot reach the network cannot phone
home, cannot load a tracker, and cannot be told anything by anyone after it
was minted. Interactive viewers may include `allow-pointer-lock` alongside
`allow-scripts` and `allow-downloads` so 3D and playable pieces can capture
pointer movement on user click, while keeping `allow-same-origin` off and
omitting `allow-pointer-lock` on capture and check frames.

A viewer that only lists pieces needs even less. Everything in §8 is public
chain data, so a gallery, a market page, or an artist's page can be built
without contacting whoever minted the work.

### Reference implementation

The reference implementation of the document assembler, harness, and indexer recipes is published on npm as `aleatory-embed-renderer`:

```bash
npm install aleatory-embed-renderer
```

It provides:
- `<aleatory-viewer>`: a web component for zero-framework HTML, Vue, Svelte, or Angular.
- `<AleatoryViewer />`: a React component supporting live and frozen clock modes, DPR clamping, and lifecycle callbacks (`onReady`, `onError`, `onViolation`).
- `buildDocument` and `createPrng`: core document assembler and deterministic zero-warmup PRNG for headless capture, CLI tools, and Node indexer backends.
- `extractPieceMetadata`, `decodeCode`, and `fetchMintRecord`: TzKT indexer helpers for extracting seeds, parameters, and contract code.
