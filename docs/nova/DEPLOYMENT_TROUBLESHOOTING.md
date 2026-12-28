# "The workspace used to ask about cloud config" — what changed, and what to check

The workspace runs on this device. There is no cloud workspace to configure, so
`GET /api/workspace/config` is gone and the client never asks for an account,
a Supabase URL or a publishable key.

If you are looking at an old deployment, or at a fork that still has the Phase 2
cloud code, here is the mapping from each old answer to the new situation:

| Old reason | What it meant | What it means now |
| --- | --- | --- |
| `not-configured` | `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` missing | Irrelevant. Nothing in the app reads those variables at runtime; the workspace opens straight into the device store. |
| `invalid-url` / `invalid-key` / `key-conflict` | A variable was set but rejected | Irrelevant for the workspace. The community and chat features still validate their own Supabase credentials server-side. |
| `route-missing` (404) | The deployment was not serving the route | **Expected.** The route no longer exists. A 404 here is correct, not a misconfiguration. |
| `server-error` / `invalid-response` / `timeout` / `unreachable` | The probe could not get a usable answer | Irrelevant: nothing probes this path. Check the routes the app actually calls — see below. |

## What the deployment must still serve

| Route | Why it matters |
| --- | --- |
| `/` | the app shell (SPA rewrite) |
| `/api/nova/config` | which AI providers are configured; the AI surfaces read it |
| `/api/nova/diagnostics` | the diagnostics card on the settings page |

Everything else about the workspace — projects, documents, tasks, the Star
Library, chat history, profile — lives in `localStorage` on the reader's device.

## Probe the deployment yourself

This sandbox has no outbound network, so run it where you have connectivity:

```bash
npm run check:deployment -- https://your-app.vercel.app
```

It calls `/api/nova/config` and `/`, prints status, content type, timing and
body, then a verdict and the next step. Exit code is non-zero when either
endpoint is unhealthy.

## Migrating old cloud data

If a reader has data in a Supabase project from an earlier deployment, export it
read-only and import it into the device store:

```bash
SUPABASE_URL=https://project.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=... \
node scripts/migrate-cloud-to-device.mjs --user <uuid> --out export.json
```

Then open **Profile → Import cloud export** and choose that file. The importer
validates the payload before writing, keeps the original row ids, re-keys every
row to this device, and only takes `display_name` from the profile. See
`docs/TECHNICAL_ARCHITECTURE.md` for the payload shape and the guarantees.

## Two bugs the old probe had (kept for the record)

1. **A failed probe was cached for the whole session.** One cold start or one
   offline moment at first paint locked Chat until a hard reload.
2. **The timeout was 8 s** — shorter than a normal serverless cold start, which
   turned a healthy-but-slow deployment into a permanent "unreachable".

Neither can happen now: the workspace makes no such call before it renders.
