# FunDive platform — docs

Running a shop? [self-hosting.md](./self-hosting.md) goes from nothing to a live
app. Working on the platform? [development.md](./development.md) goes from a
clone to a working app on your machine. Then [architecture.md](./architecture.md)
— the platform-vs-deployment model, the config surface, and the upgrade
contract. The rest cover one slice of
the platform each; read the one closest to the change you're making before you
dive into source.

| Doc | What it covers |
| --- | --- |
| [about.md](./about.md)                                 | Who makes FunDive: a non-profit project by Eric Odle and Billy Evalt, field-tested with help from Fun Divers Taiwan |
| [development.md](./development.md)                     | Local development: clone → Docker stack → running app with seeded logins, and what to do when it will not start |
| [self-hosting.md](./self-hosting.md)                   | Non-technical step-by-step: create your shop's deployment repo → Supabase → Cloudflare → live app, first admin, go-live checklist |
| [shutdown.md](./shutdown.md)                           | The reverse: settle up, take the data out, and switch the app, the services and the accounts off in an order that strands nothing |
| [architecture.md](./architecture.md)                   | Platform-as-dependency model, `defineConfig` + `.env` surface, the `fundive` CLI, runtime boundaries, versioning contract |
| [configuration.md](./configuration.md)                 | Making it your shop: every `fundive.config.ts` field, branding assets in `public/`, Terms of Use, credentials and worker names |
| [i18n.md](./i18n.md)                                   | Shop-facing language: `locale.language`, the `src/i18n` message catalogs, adding strings and languages |
| [data-model.md](./data-model.md)                       | Every table, the unified `events` model, catalog reference tables, RLS patterns, the migration history |
| [authentication.md](./authentication.md)               | Sign-up trigger, `useAuth`, role gating, `ProtectedRoute` / `AdminRoute` |
| [events-and-bookings.md](./events-and-bookings.md)     | Calendar rendering, register-form wizard, what `create-registration` writes, who registered whom, finishing a course on a later one |
| [payments.md](./payments.md)                           | Money rules: owed/paid/balance math, the two ledgers, spending credit, and what each kind of cancellation does to the money. Print-ready copy: [payments.pdf](./payments.pdf) (generated — see the recipe at the top of the markdown) |
| [admin.md](./admin.md)                                 | Admin routes, event detail, transport runs, the pack checklist, event memos, the diver directory and profile gaps, the dashboard, staff revenue, backup and shutdown |
| [dive-site-maps.md](./dive-site-maps.md)               | Bathymetry (formerly dive-site maps): diver-contributed 3D seafloor maps, the implicit 1 m lattice, honest-gap surfacing, contribution model. Admin-only for now |
| [wildlife-taxa.md](./wildlife-taxa.md)                 | The wildlife catalog: sightings keyed on scientific name, every language's name hung off that one row, diver proposals, synonym merges |
| [coral-surveys.md](./coral-surveys.md)                 | Coral tracker: crowdsourced coral monitoring against the CoralWatch Coral Health Chart: survey plus colony rows, RPC-only writes, staff moderation, the bleaching arithmetic |
| [ocean-data.md](./ocean-data.md)                       | The community projects (Almanac, Bathymetry, Coral Tracker, Trash Tracker) and the shared Ocean Data catalogs: their flags, repositories, where their data lives today, the planned central databases, hosting |
| [trash-tracker.md](./trash-tracker.md)                         | Trash tracker: marine trash as its own module, amount bands, ICC material split, "none" kept apart from blank, moderation, and switching it off |
| [packages.md](./packages.md)                           | Partner-shop registration network: product tiers, add-on/room estimate, recommendation email, kickback ledger |
| [trusted-partners.md](./trusted-partners.md)           | Vouched partner-shop directory + server-relayed diver→partner messaging (email privacy) |
| [push-notifications.md](./push-notifications.md)       | Web Push: VAPID, service worker, Cloudflare cron sender, `/admin-broadcast`, `/notify-duty`, `/admin-booking-transfer`, CORS |
| [offline.md](./offline.md)                             | Today's logistics day board kept on staff devices: what is stored, what is deliberately redacted, how a read falls back |
| [testing.md](./testing.md)                             | Unit vs integration conventions, `mockQueryBuilder`, test layout |
| [deployment.md](./deployment.md)                       | The deployment repo and the `fundive` CLI: which secret lives where, the two workers, edge functions, migrations, GitHub Actions, upgrading, adopting an existing database |
| [security-audit.md](./security-audit.md)               | Audit (2026-08-07): findings by severity, what was verified clean, residual risks |
| [security-audit-2026-09.md](./security-audit-2026-09.md) | Audit (2026-09-11): 2 High here (anon-executable RPC, baseline default privileges), 2 Medium in both repos |

## Conventions called out across docs

- **Migrations are immutable once released.** A migration in a published tag is a
  public contract — add a forward migration, never edit an applied one. See
  [architecture.md](./architecture.md#versioning-the-upgrade-contract) and
  [data-model.md](./data-model.md#migrations).
- **Config over source edits.** Shop-specific values live in
  a shop's deployment repo (`fundive.config.ts`, `.env.local`, `public/`, the
  two `wrangler.toml` files) — never hardcoded in `src/`. See
  [configuration.md](./configuration.md) and
  [architecture.md](./architecture.md#the-customization-boundary).
- **One language per deployment.** Shop-facing UI text is chosen by
  `locale.language` in `fundive.config.ts` and lives in the `src/i18n`
  message catalogs, not as inline literals. See [i18n.md](./i18n.md).
- **Unified `events` table.** Dives and courses are one `events` table with a
  `kind` discriminator; bookings/duties/admin_notes/vehicles/waivers reference it
  by a single `event_id → events(id)`.

## Commands

Working on the platform, from this repo's root (they read `.env.local`; the
[Makefile](https://github.com/fundive/fundive/blob/main/Makefile) has the full list):

```sh
make start     # boot the local Supabase stack (Docker)
make dev       # dev server against the local stack
make test      # typecheck + lint + every test suite
make reset     # replay every migration + seed locally
```

Running a shop, from its deployment repo
([deployment.md](./deployment.md)):

```sh
npx fundive db push           # the platform's migrations, into your database
npx fundive functions deploy  # edge functions, with your config
npx fundive build && npx fundive deploy
npx fundive deploy push       # the push worker (optional)
```
