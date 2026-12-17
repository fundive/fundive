# Local development — from clone to a working app

Everything here runs on your machine: a Supabase stack in Docker, Vite, and a
database seeded with test divers you can sign in as. Nothing is created in the
cloud and nothing costs money.

If you are a shop owner wanting a **live** app rather than a development copy,
you want [self-hosting.md](./self-hosting.md) instead — it is the same journey
with hosted services, written for someone who does not code.

**Prerequisites**

- [Node.js](https://nodejs.org) LTS and npm
- [Docker](https://www.docker.com), running

The Supabase CLI ships as a dev dependency, so `npm install` provides it. Don't
install it globally — a global CLI on a different version is the usual cause of
a stack that boots but won't migrate.

## 1. Clone and install

```sh
git clone https://github.com/fundive/fundive.git
cd fundive
npm install
```

## 2. Point the app at the local stack

```sh
cp .env.example .env.local
```

There is nothing to fill in. The three values the app needs come already set
to local ones:

```sh
VITE_SUPABASE_URL=http://127.0.0.1:64421
VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0
VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
```

None of these are secrets:

- The **anon key** is the Supabase CLI's fixed local demo key. It is identical on
  every machine, signs tokens for a database only you can reach, and is not the
  key your deployment will use.
- The **Turnstile site key** is Cloudflare's published always-pass test key, so
  the captcha on guest registration renders and clears without a Cloudflare
  account. Its paired always-pass secret is
  `1x0000000000000000000000000000000AA`; the edge functions get it from their
  own file (step 6).

If `supabase start` ever reports different ports, `make status` prints the real
ones.

## 3. Boot the database

```sh
make start
```

First run pulls the Postgres, Auth, PostgREST and Studio containers, so give it
a few minutes. It then applies every migration in `supabase/migrations/` and the
seed files listed in `supabase/config.toml`, and starts the edge functions
(step 6).

You now have:

| | |
| --- | --- |
| API | http://127.0.0.1:64421 |
| Studio (browse + edit the DB) | http://127.0.0.1:64423 — or `make studio` |
| Mailpit (every email the app sends) | http://127.0.0.1:64424 |

## 4. Run the app

```sh
make dev
```

Vite prints a URL — open it.

## 5. Sign in

`supabase/seeds/test-users.sql` creates three confirmed accounts, one per role:

| Email | Password | Role |
| --- | --- | --- |
| `diver@diver.diver` | `diverdiver` | diver |
| `admin@admin.admin` | `adminadmin` | admin |
| `staff@staff.staff` | `staffstaff` | staff |

The login page shows a button per account in dev builds, so you can fill the
form with one click rather than typing them. Sign in as **admin@admin.admin** to
see the whole app — creating events, managing divers, the catalog editors and
the admin dashboards all live behind that role.

The dive-site catalog starts filled in, too: `supabase/seeds/dive-sites-taiwan.sql`
loads the nineteen Taiwan dive sites the Fun Divers Taiwan website lists, with
their Chinese and Japanese names and coordinates, so the almanac, the trackers,
bathymetry and the event form have real places to pick from.

Signing up through the app instead gets you a `diver`. To promote an account,
open Studio → `profiles` → set `role` to `admin`, or run in Studio's SQL editor:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

(On a deployed shop this is [self-hosting.md Part 8](./self-hosting.md), which
does the same thing through the hosted Supabase dashboard.)

## 6. The edge functions

Registration, account creation, and the emails and PDFs that go with them run as
Supabase Edge Functions. `make start` serves all of them with the rest of the
stack, at `http://127.0.0.1:64421/functions/v1/<name>`; there is nothing else to
run.

They read their settings from `supabase/functions/.env`, which is gitignored.
`make start` (or `make dev`, which starts the stack when it is down) creates it
from `supabase/functions/.env.example`:

- **Mail goes to Mailpit.** `SMTP_HOST=inbucket` sends every email a function
  writes, PDF attachments included, to Mailpit at http://127.0.0.1:64424
  instead of a real inbox. The Gmail values are only the sender's address and a
  placeholder password, so they need not be real.
- **Turnstile** gets Cloudflare's always-pass test secret.

After changing the file, restart the stack (`make stop && make start`): the
functions read it once, when they start.

A live shop sets neither the file nor the `SMTP_*` values: its functions send
through Gmail with the secrets in
[deployment.md § The edge functions](./deployment.md#the-edge-functions).

**Don't use `supabase functions serve` here.** `make start` already does its
job, and in this repository it stops with `FileWatcherError`. It watches every
file under the project folder, `node_modules` included (about 60,000), and
runs into Linux's limit on watched files (`fs.inotify.max_user_watches`,
65,536 by default), which an editor's own watches use part of. If you do need
it, raise the limit first:

```sh
sudo sysctl fs.inotify.max_user_watches=524288
```

Push notifications need VAPID keys and a deployed Cloudflare Worker; they stay
off locally, which is deliberate — see [push-notifications.md](./push-notifications.md).

## 7. Run the tests

```sh
make test
```

That is typecheck + lint + `deno check` over the edge functions + every Vitest
project. The unit suite needs nothing but `npm install`; the integration,
scenario and security suites talk to the local stack, so `make start` has to
have run. See [testing.md](./testing.md).

## Everyday commands

```sh
make dev       # Vite against the local stack
make start     # boot the stack        make stop    # shut it down
make status    # ports and keys        make studio  # open Studio
make reset     # wipe and re-apply every migration + seed
make test      # the full gate         make lint    # eslint only
```

`make reset` is the one to reach for when local data gets into a state you can't
reason about: it drops the database, replays every migration, and re-seeds the
three test accounts. It never touches anything remote.

## Writing a migration

Schema changes are platform changes: every shop gets them with
`npx fundive db push` after moving its pin. Migrations are **forward-only**,
and a released one is never edited, because shops' databases record each
version they have applied.

```sh
# 1. Add supabase/migrations/YYYYMMDDHHMMSS_<slug>.sql
make reset    # 2. replay every migration + seed locally (or `make diff` first)
make test     # 3. the integration suite exercises the new schema
```

Write each migration so it is safe on a database that was adopted from
another repo as well as a fresh one (`if not exists` guards, `create or
replace`), and revoke from `anon` explicitly: see
[deployment.md § Adopting an existing Supabase project](./deployment.md#adopting-an-existing-supabase-project).

## Trying the deployment flow locally

`npx fundive` from a deployment repository is how shops build and deploy. To
exercise it against your checkout, create one with `node cli/index.js init
../my-shop`, point its `fundive` dependency at this checkout
(`npm pkg set dependencies.fundive=file:../fundive` in `../my-shop`, then
`npm install`), and run the commands from there. For a check that matches a
real install, `npm pack` this repo and depend on the tarball instead: a `file:`
link also exposes the platform's dev dependencies, which a real install does
not have.

## Continuous integration

`.github/workflows/ci.yml` gates every push and pull request to `main` with
four parallel jobs: `eslint`, `tsc` (`tsc -b` for the app, then
`tsconfig.test.json` for the tests, which Vitest runs without checking their
types, then the push worker in `workers/push/` with its own tsconfig), the
`unit` vitest project, and `deno check` over the edge functions.
`make typecheck` runs the same three `tsc` passes locally; it needs
`npm ci` run once in `workers/push/`, as the unit tests already do.

The Deno job exists because `supabase/functions/` is in **no** tsconfig — `tsc`
never looks at it. It type-checks every edge module whose import graph is free
of `npm:` / `jsr:` specifiers, and fails if fewer than ten modules qualify, so a
refactor cannot quietly reduce it to checking nothing.

The integration, scenario and security suites are **not** in CI: they need the
local Supabase stack. Run them with `make test` (or `make preflight`) before
pushing. Nothing deploys from this repository; shops deploy from theirs.

## Where to go next

- [architecture.md](./architecture.md) — how the platform and a deployment
  relate, and where the customization boundary sits.
- [configuration.md](./configuration.md) — making a deployment yours: `fundive.config.ts`,
  branding assets, Terms of Use.
- [data-model.md](./data-model.md) — the unified `events` table and everything
  hanging off it.
- [deployment.md](./deployment.md) — which secret lives where, and shipping to
  Supabase + Cloudflare.

## Troubleshooting

**`make start` hangs or a container won't come up.** Check Docker is running,
then `make stop && make start`. If a port is taken, `docker ps` shows what has
it — FunDive uses 6442x precisely so it can sit alongside another Supabase
project.

**The app loads but every list is empty and nothing errors.** The client is
pointed at a stack that isn't answering. Compare `.env.local` against
`make status`; the lib helpers swallow auth failures and return `[]`, so a wrong
key looks like an empty database rather than an error.

**`npm run build` fails with "This env cannot produce a shippable bundle".**
Expected, if `.env.local` still holds the local values — a production bundle
pointing at `127.0.0.1`, or carrying Cloudflare's always-pass captcha key, is
never what you meant. The message names each one. `make dev` is unaffected;
only `build` is gated (`src/vite/build-env.ts`).

**Integration tests fail with `expected false to be true`.** That signature is
bad keys, not bad code. `make start`, then re-run.

**Sign-in rejects the seeded accounts.** They are created by the seed files,
which run on `supabase db reset` — `make reset` puts them back.
