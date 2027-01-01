# The stamp card collectible

Everybody who takes part in Genuary 2027 has a stamp card on
`/genuary/stamps`. From February 1, 2027 at 00:00 UTC, a card with seven stamps
or more can be claimed as a token: one per wallet, sent to the wallet that
earned it, minted by us. The owner puts a name on it, sees it on the card, and
signs a message that costs nothing.

Three parts do it, and the chain settles any disagreement between them.

| | |
|---|---|
| `contract/stamp_card.py` | The FA2 contract that holds the cards. |
| `src/lib/genuary-claim-desk.ts` | The site: checks the owner's signature, works out the card from the chain, and puts it in line. |
| `provider/claims.mts` | The minter: takes the line and mints, inside the provider daemon, signing as its agent. |

## What a card holds

Each token carries its whole record, so a card can be redrawn from the contract
alone.

- `aleatory:stamps` in the token's metadata is the record: the wallet, the name its
  owner put on it, then every stamp with its day, its kind and the hash that decides
  its drawing. The bytes
  are laid out at the top of `src/lib/genuary-card-art.ts`.
- `code` in the contract's storage is the program that draws it, one HTML file
  with no dependency. Save it, and open it with a record in hex after a `#`.
- The token's metadata document on IPFS has the same drawing as an SVG and a
  PNG, which is what wallets and marketplaces show. It is called "skllz's Genuary
  Stamp Card", or "Genuary 2027 Stamp Card" with no name on it. Its description counts the
  card's days and gold stamps, `externalUri` is the card's own page, and
  `creators` is the contract's administrator, the wallet that stands for Aleatory.

The contract's own metadata is written once, at the deploy, and has no setter. Its
picture is `public/genuary/stamp-cards.png`, the sample of a full month served from
the site, so that file keeps its name and place.

`contract/stamp-card.html` is that program. `npm run build:stamp-card` writes it
from the site's own drawing code, with the collection's picture beside it, and a
test holds the program and the site to the same drawing.

A full drawing is 100 KB for seven stamps and 270 KB for a complete month, 26 to
69 tez of storage a card. The record is 250 bytes to 1.7 KB.

## What it costs

Measured on a local chain running the current protocol.

| | |
|---|---|
| The contract, once | 5.7 tez |
| A card with 7 stamps | 0.15 tez |
| A card with 15 stamps | 0.21 tez |
| A card with all 62 | 0.52 tez |

Three hundred cards come to about 65 tez, and 155 if every one were full.

## Who can do what

| | |
|---|---|
| **Minter** | The render provider's agent. Mints a card to a wallet that has none. |
| **Admin** | Names another minter, pauses minting, and hands itself on in two steps. |
| **Owner** | Holds, moves and sells the card, as with any FA2 token. |

Nobody can change, move or take back a card once it is minted, and the drawing
program has no setter. A wallet that gives its card away has still had its one.

A leaked agent key can spend the tez in it and mint cards that nobody earned, to
wallets that have not claimed yet, until the admin pauses the contract or names
another minter. A new agent for the provider is a new minter here too, with
`set_minter`, which the admin signs.

**Pieces come first.** The agent publishes pieces and mints cards with one key, and
an account takes one operation a block, so the two take turns
(`provider/turns.mts`). Cards wait while any piece is waiting. A piece found while a
card is on its way waits for that one operation, about a block, which it spends
being drawn. Minting always leaves the agent 5 tez for pieces.

The provider's machine also holds the event store's token, because the line of
claims is kept there. That token reaches the draws, the ballots and the blocklist
too, so the machine deserves the care the store gets.

## What a claim is

**A card is final when nothing can change it.** The site takes a claim once the
event's last block is final, the list of entries was read after it with every
read answered, and the record of collects has passed it. Until then the page
says the last January stamps are being added and puts the claim in by itself. A
wallet that entered by email waits for the Day 31 draw, which is what puts that
stamp on. One case is left: a wallet whose only emailed entry is Day 31's,
claimed before that draw is run, gets its card without that stamp.

**The card explains itself.** Its face says whose it is, how many of the 31 days are
on it, and what each kind of stamp means, with the count beside it. Collected counts
every collected stamp, and "on the day" says how many of those are gold.

**A name is up to 24 letters, numbers, spaces and `. - '`.** `cardName` in
`src/lib/genuary-card-art.ts` is the rule. The site's form, its server, the record
and the program on chain all hold to it, and a name is drawn as strokes, so no text
of anybody's reaches the SVG. The form starts with the wallet's .tez name when a card
can carry it, and goes back to that when it is left empty.

**A claim is fixed when it is made.** Its name and its stamps stay as they were. An
entry blocked before the claim is off the card. One blocked after it stays on that
card. Jurors and wallets that are ineligible for prizes can claim: a card is a record
of taking part.

**Only its owner can claim a card.** The card carries the name for good, so the
wallet signs for it, with no operation and no cost. The message names the card, the
wallet and the contract, with the time it was signed:

```
Tezos Signed Message: aleatory.art 2027-02-01T09:00:00.000Z Put "skllz" on my Genuary 2027 stamp card and send it to tz1…. Card contract: KT1…
```

It is signed as packed text, which starts with `05` and so can never be read as an
operation. The server builds the message again from the claim it was sent and checks
the signature against the wallet's own key. A signature is good for a day, for a card
that has to wait for the last draw, and sending one twice changes nothing: the first
claim stands. The stamps are worked out from the chain, whatever the request says.

**Every step can be taken twice.** The claim is written if none is there. The
minter asks the chain before it sends, sends up to ten cards in one operation, and
sends an operation again when ten blocks pass without it. The contract refuses a
second card for a wallet. A crash, a dropped operation or two minters at once end
in one card.

**Spending has a ceiling.** `ALEA_CARD_DAILY_TEZ` is the most a UTC day may cost, 100
tez unless set. At the ceiling, or with the agent short of tez, claims wait in line
and go out once there is room.

## Setting it up

The deployer wallet needs about 7 tez, 5.7 of them for the contract. On the machine
you deploy from, with the environment the platform
contracts were deployed with (`TEZOS_WALLET_PRIV_KEY`, `ALEA_ADMIN_ADDRESS`,
`ALEA_TREASURY_ADDRESS`, `ALEA_AGENT_ADDRESS`):

1. `npm run build:contracts`, then
   `npm run deploy -- --network mainnet --only stampCard` originates the contract,
   with the agent as its minter, and writes `stampCard` into
   `contract/deployments/mainnet.json`. Commit that file: the site and the minter
   read the address from it, and claiming stays closed while it is absent.
2. Before February, send the agent the tez the cards will cost, on top of what it
   keeps for pieces.
3. On the provider's machine, update the checkout, add these to its environment and
   restart the daemon:

```
UPSTASH_REDIS_REST_URL=<the site's>
UPSTASH_REDIS_REST_TOKEN=<the site's>
```

The network is the one the provider's own node is on (`TEZOS_RPC`), which the daemon
asks for, so no setting names it.

The daemon logs `minting stamp cards from KT1… as tz1…, line
genuary27:mainnet:production:` when it is ready, weeks ahead of the event if you
like. The `line` must be the production site's, which it is unless
`GENUARY_DEPLOY_CONTEXT` says otherwise.

### Rehearsing it on shadownet

The same three steps with `--network shadownet`. An environment file written for
mainnet names a mainnet node, so export these over it first:

```
export PUBLIC_TEZOS_NETWORK=shadownet
export TEZOS_RPC=https://rpc.tzkt.io/shadownet
```

A card can be claimed once the event is over, so the site under test needs
`GENUARY_REHEARSAL_START` 31 days back or more. Give the machine that mints the same
value, and the same line of claims: `GENUARY_DEPLOY_CONTEXT` is the Netlify context
the site was built in, and `GENUARY_REVIEW_ID` the pull request's number for a deploy
preview.

## Keeping it going

A claim that cannot go out says why in the daemon's log and in the message of its
heartbeat, which stays up while pieces render: too little tez, the daily ceiling, a
paused contract, another minter named, or a card that keeps failing. Send tez to the
agent's address to top it up. Nothing else needs doing: the line is kept, and the next
pass goes on with it.
