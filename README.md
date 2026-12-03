# Meal Log

A nutrition planner and ChatGPT plugin, centered on what remains to eat today. Meals live in a persistent D1 database, keyed by the authenticated ChatGPT user's Site-scoped ID. New chats read the same records; chat history is never the database.

## Run your own copy

This repository contains application source only, with no meal records, credentials, or existing deployment identity. Fork or clone it to create your own deployment and database. Sharing this repository does not install the ChatGPT plugin or grant access to another person's tracker.

In Codex with the Sites plugin enabled, open this repository and ask:

> Deploy this Meal Log app as a new private Site in my account. Create a new project, preserve the D1 database and MCP capability, apply both migrations, and connect the generated ChatGPT plugin. Do not reuse another deployment's project ID.

The hosting manifest intentionally omits `project_id`; the Sites workflow adds your new project ID when creating your deployment. Hosting requires Sites access. This app relies on Sites-provided identity headers and must not be deployed directly as an unauthenticated Cloudflare Worker.

## Using it

Install/connect the **Meal Log** plugin in ChatGPT (Plugins → Personal → Created by you). Select it in a conversation, then describe a meal or attach a photo and ask to log it. Ask for corrections in the same chat or another chat with the plugin enabled. The assistant reads the saved meal ID and version before editing.

Examples:

- “Log this as lunch.” (Attach a photo.)
- “I actually ate half of yesterday's chicken bowl. Correct that entry.”
- “Show today's meals and this week's totals.”
- “Help me set daily calorie and macro goals.”
- “Plan dinner around what I have left today.”
- “I ate the planned lunch, but only half the portion.”

Photos are interpreted in ChatGPT and are not uploaded to this service. The database stores the food, portion, date, meal type, total kcal, protein/carbs/fat in grams, estimate source, planned/eaten status, notes, and revision history. This app contains no OpenAI API client and requires no API key.

The dashboard leads with remaining calories, protein, carbs, and fat against your daily goals, including a forecast after planned meals. It supports goal editing, meal plans, marking plans eaten, manual logging, corrections, removals, and a weekly chart with macro totals. Weeks run Monday–Sunday in America/Los_Angeles. Averages include only days with saved meals; an empty day is unlogged, not confirmed zero intake. No targets are assumed. Goals take effect on a chosen date and recur until superseded; goal revisions are preserved. Unknown macros stay null, and totals/remaining amounts are marked incomplete rather than pretending missing macros are zero.

## Data correctness and privacy

- All reads and writes are scoped to authenticated user identity supplied by Sites. The Site starts owner-private.
- Writes use unique request IDs. Exact retries return the existing result.
- Corrections and removals require the current entry version. Stale edits fail rather than overwrite another chat's change.
- Entry updates and history are committed together with D1 batches.
- Removal excludes a meal from totals while preserving history. No automatic deletion of uploaded chat photos is implied.
- The browser UI uses the same service as the MCP endpoint. Browser writes enforce same-origin requests.
- Authentication is owned by Sites; never expose this Worker directly outside the Sites authenticated boundary.

## Development

Requires Node >=22.13.0. The Sites starter supplies the Vinext/Cloudflare integration.

```sh
npm run install:ci
npm run db:generate  # only after changing db/schema.ts
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_woozy_kabuki.sql
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0001_productive_maginty.sql
npm run dev
```

Apply each pending local migration once. Hosted migrations are applied by Sites during publication. Local test data is not published.

```sh
npm run test
npm run typecheck
python3 tests/http-smoke.py  # with local dev server running on port 5173
```

The integration smoke test uses the starter's loopback-only mock sign-in and disposable meals in local D1. It checks both REST and MCP operations. Unit tests use a SQLite-backed D1 adapter and cover persistence across reopening, account isolation, edits across weeks, midnight/DST dates, idempotency, revision conflicts, removal, and validation.

## Deployment

For an initial deployment, create a new Site through the Sites skill and save its new identity in `.openai/hosting.json`. For subsequent updates, reuse that identity. Preserve `d1: "DB"` and `capabilities: ["mcp"]`. Source is synchronized before packaging; do not upload secrets, `.wrangler`, or `.sites-runtime`.

Sites creates the private ChatGPT plugin on publication. If not installed automatically, retrieve the connection with `get_site(include_mcp_connection: true)` and offer the returned plugin ID for installation. Tools may require a new chat to appear.

The `/mcp` endpoint supports stateless discovery, initialization, tool listing, and tool calls. Eleven tools cover tracker totals, entry lookup, additions, corrections, removals, history, reading/setting goals, planning meals, reading multi-day plans, and marking plans eaten. Model-facing instructions distinguish logging requests from informational calorie questions and preserve estimation assumptions.

## Validation limits

The implementation passed the production build, TypeScript checks, persistence tests, and local authenticated HTTP/MCP smoke test. Visual browser QA could not be completed because browser attachment was unavailable in the authoring desktop app. Real iPhone/plugin connection testing remains necessary after installation.

## Goals, macros, and plans

`get_tracker` returns eaten and planned nutrition separately, daily remaining amounts, forecasts after the plan, and Monday–Sunday totals. Negative remaining amounts mean over target. Each nutrient includes a known subtotal plus a count of meals missing that value; exact totals and remaining values are null when incomplete.

`get_goals(date)` returns the active targets and `version_for_date`. Use that exact version with `set_goals(effective_date, expected_version, request_id, targets, notes)`. Always send all four targets; null leaves a target unset. All-null targets clear the goal from that effective date. Saving goals never backfills earlier dates or modifies already-scheduled later goal changes.

`plan_meal` saves one planned meal. Repeat per meal to plan multiple days; `get_meal_plan` reads an inclusive date range. `correct_entry` revises plans and `remove_entry` cancels them. `mark_meal_eaten` updates the existing record instead of adding another. If the portion eaten differed, supply updated totals for all affected nutrients.

Migration `0001_productive_maginty.sql` adds nullable macros and an `eaten` default for existing entries, plus the goal revision table. It preserves existing meals and original history. Never edit an applied migration.
