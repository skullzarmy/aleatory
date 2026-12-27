# Deploying

Three things go up, and they are independent. Two are static-ish sites on
Netlify; one is a process you keep running.

```
isolate     a static page on its own domain, executes generator code
site        the Next app, everything a visitor sees
daemon      renders minted pieces and publishes their metadata
```

Nothing here is required to run Aleatory. The contracts are open and the
interface is [ALEATORY-001](interface.md); this is how *we* run it.

---

## Order

**Isolate first.** The site's CSP `frame-src` is built from
`NEXT_PUBLIC_ISOLATE_ORIGIN` at build time, so deploying the site before the
isolate has a host bakes `localhost` into the policy and needs a rebuild, not
just an environment change.

The daemon can go up any time. Nothing waits on it: pieces sit holding their
generator's pending document until it appears, and it renders whatever
accumulated.

---

## 1. The isolate

A single static file. No build step, no environment variables, no secrets.

Netlify site settings:

| | |
|---|---|
| Base directory | `isolate` |
| Publish directory | `.` |
| Build command | *(none)* |
| Environment | *(none)* |

Give it a domain of its own. Not a path on the app's domain: it runs code
published by strangers, and a separate origin is what keeps that away from
wallet state and session storage.

One isolate serves every network. It knows nothing about chains, it only runs
what it is handed over `postMessage`.

### frame-ancestors

`isolate/netlify.toml` lists who may frame it. Anything not on that list gets a
blank frame and nothing in the console beyond a CSP notice, which includes
Netlify's own `*.netlify.app` preview URLs. Add your hosts there before
concluding that previews are broken.

---

## 2. The site

Netlify site settings:

| | |
|---|---|
| Base directory | repository root |
| Build command | `npm run build` |
| Publish directory | `.next` |
| Plugin | `@netlify/plugin-nextjs` (already in `netlify.toml`) |

Environment: section 1 of `.env.example`, which is the block marked as the
Netlify one. Two of them are per-deployment and easy to leave wrong:

```
NEXT_PUBLIC_ISOLATE_ORIGIN=https://…   the host from step 1
NEXT_PUBLIC_SITE_URL=https://…         this site's own URL
```

`NEXT_PUBLIC_ROUTER_ADDRESS` is the only contract address needed. The router
holds the current factory, marketplace, registry and resolver, and every
retired factory, so generators from an old one stay visible.

Genuary 2027 adds a store and a cache purge. The public site needs
`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `REVALIDATE_TOKEN`
(the same value as its admin console's), plus `NETLIFY_SITE_ID` and
`NETLIFY_PURGE_TOKEN` for edge purges. The admin console refuses to start in
production, deploy previews and branch deploys without the Upstash pair and
`ADMIN_SESSION_SECRET`; see `admin/.env.example`. Set `GENUARY_PAYOUT_WALLET`
for Art on Tezos prize payouts and `CUP_PAYOUT_WALLET` for the Collector's Cup
payout wallet (also optionally set `CUP_PAYOUT_WALLET` on the site to display it
on `/genuary/cup`). To rehearse, set `GENUARY_REHEARSAL_START` (UTC date of
rehearsal Day 1) on the shadownet site and the shadownet console, in their
production or deploy-preview context. Rehearsal settings take effect only when
`NEXT_PUBLIC_TEZOS_NETWORK` is `shadownet`; mainnet builds in every context
(production, deploy previews and branch deploys) run the real January 2027
calendar.

To draw a day locally and record it in the Genuary Upstash store:

```sh
node scripts/genuary-draw.mjs --day 2 --network mainnet --write
```

The draw uses the free entries stored for the day in the admin console. `--free-entries ./day-02.csv` adds more from a file. The CSV needs a wallet column (`address`, `wallet`, `tezos_address`, or `tezos address`), a work link column (`workUrl`, `work_url`, `work`, or `link`), and a received time column (`receivedAt`, `received_at`, or `received`, as a UTC timestamp before the day's cutoff). Without `--write`, the script runs a dry run and prints what it would write, any skipped or late CSV rows, and anything already stored for that day. `--write` reads Days 1..N-1 from the stored `results` hash (and forfeits from `forfeits`) without redrawing earlier days, stopping if any earlier day has no stored result. It requires zero skipped CSV rows and valid UTC `receivedAt` times before the cutoff, and stores the entries and the result in one step, only if the day is still as the draw read it. Optional flags: `--context <ctx>` (default `production`), `--overwrite` (replaces an existing result), `--note "<text>"` (adds a note to the result), and `--json` (prints the stored records). Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for `--write`; set `ALEATORY_SITE_URL` and `REVALIDATE_TOKEN` to purge the `genuary` cache tag after writing.

Security headers live in `next.config.ts`, not in `netlify.toml`, because they
name hosts that are environment variables. A browser enforces the intersection
of two policies, so a second copy in `netlify.toml` would silently win wherever
it was stricter.

---

## 3. The provider daemon

```
npm run provider:daemon
```

It polls, renders what is waiting, pins the image, and publishes the token's
metadata. It refuses to start without `ALEA_PROVIDER_ADDRESS`, `ALEA_AGENT_SK`,
`PINATA_JWT` and the Cloudflare pair, rather than running half configured.

Section 2 of `.env.example` is its whole environment. It needs none of the
`NEXT_PUBLIC_` values, none of the deploy keys, and neither the admin nor the
treasury address. Only the agent key, which signs `set_token_metadata` and
nothing else.

### Run exactly one

Two daemons sharing an agent key both poll the same queue, both render the same
piece, and both sign from the same account. Tezos counters are sequential, so
one of every pair of concurrent operations is refused, and you pay Cloudflare
and Pinata twice for work that produces byte-identical output.

Nothing is corrupted by it. Renders are deterministic and
`set_token_metadata` is a plain rewrite. It is waste and noise.

For redundancy use failover, not parallelism. A daemon that has been down
loses nothing: the queue is "does this piece still hold its generator's
pending document", computed from chain state every pass, so whichever process
comes up next picks up everything missed.

### Stopping

`SIGINT` and `SIGTERM` finish the piece in flight and then exit, so nothing is
left half published. A second signal exits immediately. Give it a
`TimeoutStopSec` long enough to finish a render, around 60 seconds.

---

## Setting up the box

Everything below assumes a checkout with its dependencies installed and an
`.env` beside it. The service definitions in the next section point at all
three, and systemd reports a missing one as
`Failed to spawn 'start' task: No such file or directory`, which does not say
what is missing.

```
cd ~
git clone https://github.com/skullzarmy/aleatory.git
cd aleatory
npm ci
```

`npm ci` and not `npm install`: the daemon runs from `node_modules/.bin/tsx`,
and the service references it by absolute path.

Then write `.env` in that directory, containing **only** section 2 of
[.env.example](../.env.example):

```
ALEA_PROVIDER_ADDRESS=
ALEA_AGENT_SK=
PINATA_JWT=
CF_ACCOUNT_ID=
CF_API_TOKEN=
ALEA_ROUTER_ADDRESS=
```

The push endpoint is optional and off until `ALEA_PROVIDER_PUSH=on`. It is an
unauthenticated shoulder tap that shortens one poll interval.
[provider.md](provider.md) has the wiring and the implications.

`ALEA_ROUTER_ADDRESS` is how the daemon finds the factories whose generators
it should look at. Without it, it scans nothing and reports serving no
generators while otherwise looking perfectly configured.

The agent key is a secret and belongs on this box only. It signs
`set_token_metadata` and nothing else, so a leak costs the tez in it and
nothing more, and rotating it is one `set_agent` on the provider contract.

Nothing else from your laptop's `.env` goes here. Not the deploy key, not the
admin or treasury addresses, not the `NEXT_PUBLIC_` values.

### Prove it before involving systemd

```
npm run provider:check
```

Reports what is waiting and changes nothing. It fails loudly on a missing
credential, which is much easier to read than a service that will not spawn.
If this works, the service will.

Note the three values the next section needs:

```
pwd                             # WorkingDirectory and EnvironmentFile
readlink -f "$(which node)"     # the first half of ExecStart
ls node_modules/.bin/tsx        # the second half
```

---

## Keeping the daemon running

### Linux, systemd

**Get the three real values first.** systemd resolves none of them for you,
and every one of them is a common way to fail:

```
id -un                          # the user
ls -d ~/aleatory                # the checkout
readlink -f "$(which node)"     # node, absolutely
```

Then `/etc/systemd/system/aleatory-provider.service`, substituting yours:

```ini
[Unit]
Description=Aleatory render provider
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=YOUR_USER
WorkingDirectory=/home/YOUR_USER/aleatory
EnvironmentFile=/home/YOUR_USER/aleatory/.env

# node and tsx by absolute path, not `npm run`. systemd has no shell profile,
# so nothing is on PATH: `npm` is frequently not in /usr/bin at all, and never
# is under nvm. npx would also try to resolve a package at start, over a
# network that may not be up yet.
ExecStart=/usr/bin/node /home/YOUR_USER/aleatory/node_modules/.bin/tsx provider/daemon.mts

Restart=always
RestartSec=10
# Finish the piece in flight rather than publishing half of it.
KillSignal=SIGTERM
TimeoutStopSec=60

# The push endpoint, when enabled, binds 127.0.0.1:8787 by default. Terminate
# TLS in a proxy and point it there; nothing needs to be opened at the firewall.
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/home/YOUR_USER/aleatory

[Install]
WantedBy=multi-user.target
```

```
sudo systemctl daemon-reload
sudo systemctl enable --now aleatory-provider
systemctl status aleatory-provider --no-pager -l
```

### When it will not start

> Job for aleatory-provider.service failed because of unavailable resources or
> another system error.

That is systemd failing to launch the process at all, before any of our code
runs. The journal splits it into two lines that are more specific than the
summary:

| line | what is missing |
|---|---|
| `Failed to load environment files` | the `EnvironmentFile=` path |
| `Failed to spawn 'start' task` | the `ExecStart=` binary |

Both at once usually means the checkout is not where the unit says, or
[Setting up the box](#setting-up-the-box) has not been done and there is no
`node_modules` to run from.

```
journalctl -u aleatory-provider --no-pager -n 50
```

`--no-pager` matters. Without it these commands open `less`, and on a unit with
no output yet they look like they have hung.

`ProtectHome=read-only` is deliberate: the checkout is usually under `/home`,
and `ProtectHome=true` hides it from the service, which produces the same
failure. If the checkout lives outside `/home`, `ProtectHome=true` is stricter
and fine.

`EnvironmentFile` does not understand quotes the way a shell does. Write
`PINATA_JWT=eyJ…` with no surrounding quotes, or systemd passes the quotes
through as part of the value and the daemon reports the credential as invalid.

### macOS, launchd

`~/Library/LaunchAgents/art.aleatory.provider.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>art.aleatory.provider</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string><string>-lc</string>
    <string>cd /Users/YOUR_USER/aleatory &amp;&amp; npm run provider:daemon</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/aleatory-provider.log</string>
  <key>StandardErrorPath</key><string>/tmp/aleatory-provider.err</string>
</dict>
</plist>
```

```
launchctl load -w ~/Library/LaunchAgents/art.aleatory.provider.plist
tail -f /tmp/aleatory-provider.log
```

`sh -lc` matters: launchd starts with almost no environment, so without a login
shell `node` is not on the path. The daemon reads `.env` itself, so only the
path needs solving here.

A LaunchAgent stops when the user logs out. For a machine that should serve
whether or not anyone is signed in, put it in `/Library/LaunchDaemons` and add
`<key>UserName</key>`.

### Windows

No native equivalent that handles restarts well. Two options that do:

**NSSM**, which wraps any command as a service:

```
nssm install AleatoryProvider "C:\Program Files\nodejs\npm.cmd" "run provider:daemon"
nssm set AleatoryProvider AppDirectory C:\path\to\aleatory
nssm start AleatoryProvider
```

**WSL2 with systemd**, which is the Linux instructions above and behaves
identically to production.

Task Scheduler works but has no real restart-on-crash behaviour, so a daemon
that dies stays dead until the next trigger.

### Docker, any OS

```dockerfile
FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
CMD ["npm", "run", "provider:daemon"]
```

```
docker run -d --restart=unless-stopped --env-file .env --name aleatory-provider aleatory
```

`--env-file` has the same no-quotes rule as systemd.

---

## Watching it

The daemon logs one line per piece with an ISO timestamp: what it picked up,
what it published, and the operation hash. A failed piece logs the reason and
stays in the queue for the next pass, so a burst of the same failure means
something is genuinely wrong rather than one bad piece.

A failure of the whole cycle, rather than of one piece, backs off doubling from
5 seconds to 5 minutes. Persistent backoff in the log means a dependency is
down, usually Cloudflare, Pinata, or the indexer.

To reach one piece by hand:

```
npm run provider:retry -- <KT1…> <token id>
```

`set_token_metadata` is deliberately a plain write rather than write-once, so a
piece whose publish landed without its confirmation being seen can be corrected
rather than being stuck forever.

---

## Standing up a network

Everything that differs between one network and another is an environment
variable, and they are listed above. Two things are not.

**The contracts have to exist there.** `npx tsx contract/deploy.ts` with four
distinct addresses; the script refuses if any two match or if any is the
deployer. The admin key can pause trading, change the fee and hand
administration on, so decide where it lives before running this.

**The router has to name them.** `npm run router -- --network <net> show` prints
what it currently points at, and `add-factory`, `set-marketplace`,
`set-registry` and `set-resolver` change one entry each. `deploy.ts` originates
contracts and stops, so a new factory sits unused until this runs. It asks the
chain for its own id and refuses if that disagrees with `--network`.

A new collection template means a new factory, and `add_factory` prepends
rather than replaces: new deploys go to the head and every collection an
earlier factory made keeps working.

**The provider is per network.** A provider contract and an agent key on that
chain, because a provider is a contract and cannot be shared across chains.

The isolate does not change. It never knew which chain it was on.

## Shipping a new collection template

The template is Michelson compiled into the factory, so changing it means a
new factory. Nothing migrates and no existing generator is touched; the
router keeps the old factory listed and the collections it made go on
resolving through it.

**The order is not arbitrary.** A front end built for the new template sends
the new `deploy` fields, and the factory it sends them to is whichever one the
router names. Ship the site before the router points at the new factory and
every artist's deploy hits a contract that does not take those fields. So the
factory goes up first, the router moves second, and the site ships last.

1. `npm run test:contracts`, then `npm run build:contracts`. The suites run
   against the template you are about to originate, and the build is what the
   deploy script reads.
2. Deploy to shadownet and exercise it there: a generator, a mint, and
   whatever the change was for. Also load a generator an *earlier* factory
   made, because readers are where a template change breaks what already
   exists, and that is the half nothing on chain protects.
3. Flip the environment to mainnet. Both networks live in one `.env` with one
   of them commented out, so swap which block is live and confirm the
   deployer address and chain id before anything signs.
4. `npm run deploy -- --network mainnet --only factory --dry-run`. It prices
   the origination and injects nothing. A `subtraction_underflow` here is the
   deployer being short, not a fault in the contract.
5. Fund the deployer if the dry run says so, then run it again without
   `--dry-run`.
6. Verify the factory before anyone is pointed at it: its `deploy` entrypoint
   takes the fields the new site sends, its views are present, and its
   administrator and resolver are the live ones.
7. **Restart the render provider on the branch**, before anything is pointed
   at the new factory. It reads the same contracts either way, so running it
   early costs nothing and means no piece is ever published with a document
   written by code that predates the change.
8. **The administrator points the router at it**, which is a different key
   from the deployer by design, so this step belongs to whoever holds it. The
   admin console has it under the router, or
   `npm run router -- --network mainnet add-factory KT1…`.
9. Confirm the router's head is the new factory and the old one is still
   listed behind it.
10. Merge, which ships the site, then restart the provider again from `main`
    so the box is running a released commit rather than a branch.

Steps 1 to 7 change nothing for anyone. The template is live from step 8, and
reversible there too: pointing the router back at the previous factory is one
more `add-factory`.

The provider is deliberately on both sides of that. It is the one component
whose output is correctable after the fact, since `set_token_metadata` is a
plain write and `provider:retry` republishes, so a mistake in its timing costs
a rerun rather than a stranded piece.
