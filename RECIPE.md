# StackRails

A sidebar panel with the org's StackRails policies and findings, narrowed to the repos of the space
you are in. Three summary cards say how much is failing; findings fold open by policy, and each
finding has a **✦ Fix with Claude** button that starts a Claude Code tab on it.

![StackRails](preview.png)

## What you see

The panel fills its block on the theme's `chrome` background, 12.5px text. Top to bottom:

1. **Header**, 36px: the rails icon (13px, `accent`), `STACKRAILS` (11.5px semibold, `muted`), a
   pill with the org name plus ` · <environment>` when it is not production (`raised`, 10px,
   radius 8), then right-aligned "just now / 4m ago / loading…" (10.5px, `dim`) and a `↻` button.
2. **Scope switch**, 22px buttons in a bordered row (radius 5, 10px side margin): `This space ·
   <repo names>` (flexible, truncates) and `Whole <org>` (88px). The chosen one is `selected` with
   `foreground` text; the other is `muted`.
3. **Summary**: three equal cards (`surface`, 1px `border`, radius 5): a 16px semibold number over
   a 10px `dim` label. *block findings* in `blocked`, *open findings* in `#cca700`, *policies
   failing* in `accent`.
4. **Search** input, "Search policies, findings, files…", on `background` with a 1px `input` border.
5. **Findings / Policies** switch, two 24px buttons each with a `dim` count.
6. **List**, scrolling:
   - *Findings*: one 26px header per policy, ordered block → warn → inform then by count: a chevron,
     a 3×12px severity bar, the policy name (dashes as spaces, first letter capital, 11.5px
     semibold) and a count pill in the severity colour at 15% opacity. Open, it lists up to 60
     findings: component or resource (12px) over the evidence (11px `dim`), indented 26px; then
     "+N more in the portal".
   - *Policies*: a header per severity, "BLOCK POLICIES · N failing" with a count pill; under it a
     row per policy with a 7px dot (`blocked` failing, `done` passing, `input` not run, `dim` off),
     the name and its finding count.
   - Severity colours: block `blocked`, warn `#cca700`, inform `accent`.
7. **Expanded row**: a card (`surface`, border, radius 5) with the evidence or description, a
   `muted` line of facts joined by "  ·  " (resource type, owners, detected when, status / pack,
   on or off, passing or failing, components checked, evaluated when), the file and line in
   `accent`, and 24px buttons. The primary one is `accent` with white text.

Errors replace everything under the header: the message in `foreground`, a hint in `dim`.

## How it behaves

- It loads on start, then every 30s checks: if the window is visible and the data is older than 5
  minutes, it loads again. `↻` loads now. A failed reload keeps the last data and shows "<error>:
  showing the last load" in `#cca700`.
- Every 1.5s it checks the active space. When the space changes, it lists that folder's repos.
- **This space** keeps findings whose component or resource equals a repo name, or whose file (or
  one of its causing files) starts with `<repo>/`. The cards and Policies counts follow the scope.
  With no match it shows "No findings for <repos> in <org>." with a **Show the whole <org>** button.
- Search filters on every keystroke: findings by policy, evidence, component, resource, file and
  owners; policies by name, description and pack. No match shows `Nothing matches "<q>".`
- Clicking a header or row folds it. Block and warn policy groups start open.
- **Show N findings** (policy card) switches to Findings filtered to that policy, with an `accent`
  "Policy: <name>  ✕" strip that clears it.
- **✦ Fix with Claude** opens a tab named `Fix · <policy>` (40 chars max) running `claude` with a
  task: the finding id, policy, severity, evidence, component and file, then "start with the
  StackRails rules tool, action=why … make the fix, then check it with rules action=finish". A
  notification says "Claude is on it".
- **Open in portal** opens the finding's or policy's `portal_url` in the browser. **Copy id** copies
  the id and notifies "Copied".
- The scope and the Findings / Policies choice persist in `localStorage`.
- Agent statuses are not shown; the Fix tab is an ordinary agent tab.

## Built from

- `mods/stackrails/mod.json`: `{ "place": "right", "size": 360 }` plus two palette entries,
  `tab.new {name: "StackRails", mod: "stackrails"}` and `mod.open {name: "stackrails"}`.
- `main.js`, one `View`. `gpui-kit`: `View`, `div`, `svg`. `gpui-base`: `v_flex`, `h_flex`,
  `InputState` (`change` event), `Input`. `herdr`: `exec`, `appHome`, `theme`, `checking`,
  `window` (`platform`, `visible`), `run("tab.new", {name, argv: ["claude"], task})`, `notify`,
  `spaces()` (`active`, `folder`, `name`). `cx.timer.every`, `cx.spawn`, `cx.write_to_clipboard`.
- `stackrails.py`, standard library only, run as `python -I` (Windows) or `python3 -I`. It reads
  the `mcpOAuth` entries of `~/.claude/.credentials.json` whose `serverUrl` host ends in
  `stackrails.ai`, picks one (`STACKRAILS_MCP_URL`, else `config.json` `server`, else valid before
  expired, `https://mcp.stackrails.ai` first, longest-lived), then speaks MCP streamable HTTP:
  `initialize` (protocol `2025-06-18`), `notifications/initialized`, `tools/call rules
  {action: "list", limit: 200, offset}` until `next_offset` is null, and `tools/call rules
  {action: "violations", limit: 1000, orderBy: "severity", includeTotal: true}`. Replies can be
  JSON or SSE `data:` lines. It prints `{org, server, environment, fetched_at, expires_at,
  policies, findings, findings_total}` or `{error, hint}`.
- Repo names: an inline Python script run per space; for the folder and each first-level folder
  with `.git`, the last path part of `git remote get-url origin` without `.git`, else the folder
  name.
- URL opener per platform: `explorer`, `open`, `xdg-open`.
- Art: `rails.svg` (two rails with ties), Lucide `chevron-down.svg` / `chevron-right.svg`.

## Watch out

- The finding limit is 1,000 per load; `findings_total` still counts them all for the card.
- The token is read, never refreshed. When it expires the panel says so; any StackRails call
  from Claude Code renews it.
- Windows needs backslashes in the script path passed to `exec`; macOS and Linux need `python3`.
- `window()` is read at module top level for the platform; keep other side effects out of it,
  since a broken save has already run the top level.
- Image and SVG paths are relative to the Herdr home, so renaming the folder means changing every
  `mods/stackrails/` path in `main.js`.
- Repo matching is by name only. An org that indexed a repo under another name shows nothing for it.
- A half-saved file shows "could not be re-rendered"; save again.

## Done when

- `herdr-app check mods/stackrails` passes.
- Signed in, the header shows the org and the cards show numbers; signed out, it shows "Claude is
  not signed in to StackRails" and how to sign in.
- In a space whose repo the org indexed, *This space* lists only that repo's findings; *Whole org*
  lists them all, and the open-findings card matches the org total.
- Typing in search narrows the list on each key; clearing it brings everything back.
- **✦ Fix with Claude** opens a `Fix · <policy>` tab where Claude starts on the finding.
- **Show N findings** on a policy shows only that policy's findings, and ✕ clears it.
