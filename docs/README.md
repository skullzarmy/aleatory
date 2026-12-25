# Documentation

Specifications and guides. Start with the one for what you are doing; each says
where to go next.

Four are published at <https://aleatory.art/docs>: the interface, libraries,
params and provider. They are the ones a stranger needs, and the page renders
these files rather than a copy of them. The rest are for whoever is working on
Aleatory and live here only.

The repository map, and what Aleatory is for, are in the
[root README](../README.md).

## If you are making a generator

| | |
|---|---|
| [libraries.md](libraries.md) | How a generator asks for p5 or three.js instead of carrying a copy: the tag, what can be declared, what happens at each stage, and why the record is a hash rather than a URL. |
| [params.md](params.md) | Mint-time parameters. Up to five, named and ranged by the artist, resolved by a rule specified precisely enough that another platform can build a mint UI from it alone. |

Downloadable starting points, and the local loop, are in
[`public/templates/`](../public/templates/).

## If you are building against the platform

| | |
|---|---|
| [interface.md](interface.md) | **ALEATORY-001.** the interface a conforming generator implements. Normative, and written so it can be built against without this source. |
| [architecture.md](architecture.md) | How the pieces fit and why each is shaped that way. The reasoning behind the spec, including what this deliberately does not do. |

## If you are running infrastructure

| | |
|---|---|
| [provider.md](provider.md) | Running a render provider: what you earn, how artists find you, getting listed, and the four ways it stops working quietly. |
| [deploying.md](deploying.md) | Standing up an instance: contracts, the site, the daemon, and keeping it running. |
| [stamp-card.md](stamp-card.md) | The Genuary 2027 stamp card as a collectible: the contract, the claim, what it costs, and setting up the key that mints. |
| [identity.md](identity.md) | How an address becomes a name, a face and a profile, and why we are never the authority behind any of it. |

## Directory READMEs

The code documents itself one level down.

| | |
|---|---|
| [`contract/`](../contract/) | What each contract owns, and who can change it |
| [`src/`](../src/) | The website |
| [`isolate/`](../isolate/) | The origin artwork runs in |
| [`provider/`](../provider/) | The render provider |
| [`bot/`](../bot/) | The stats bot |
| [`admin/`](../admin/) | The operator console |
| [`scripts/`](../scripts/) | Deploying contracts, and the build steps |

## If you are an agent, or pointing one here

| | |
|---|---|
| [`public/skill/`](../public/skill/SKILL.md) | A map, and one skill each for the artist, the provider operator, and anyone building against ALEATORY-001. Served at `/skill/SKILL.md`, `/skill/aleatory-generator/SKILL.md`, `/skill/aleatory-provider/SKILL.md` and `/skill/aleatory-interface/SKILL.md`. |
| [`public/llms.txt`](../public/llms.txt) | The artist one as a single page, served at `/llms.txt` for anything that reads a site instead of installing a skill. |
| [`AGENTS.md`](../AGENTS.md) | Working on the platform itself: what ships, the contracts, and the traps that have cost real time. |
