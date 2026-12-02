# StackRails for Herdr

A [Herdr](https://herdr.dev) mod that puts your [StackRails](https://stackrails.ai) policies and
findings next to your agents. It shows what fails in the repos of the space you are working in,
and a **Fix with Claude** button on each finding opens a Claude Code tab that fixes it.

![StackRails panel in Herdr](preview.png)

## What it does

- **Follows your space.** The panel reads the git repos in the active Herdr space (the space
  folder and the repos one level inside it) and shows the findings for those repos. Switch to
  **Whole org** to see everything.
- **Summary at a glance.** Three cards: block findings, open findings, policies failing.
- **Findings**, grouped by policy and sorted by severity (block, warn, inform), each group
  folding open to its findings. A finding opens to show its evidence, owners, file and line, and
  three actions:
  - **✦ Fix with Claude** opens a new Herdr tab running Claude Code with the finding as its task.
    Claude asks StackRails why it failed, makes the fix and checks it with StackRails before it
    reports back.
  - **Open in portal** opens the finding in the StackRails portal.
  - **Copy id** copies the finding id.
- **Policies**, as an accordion by severity, each showing whether it is on, passing or failing,
  its pack, how many components it checked and when. **Show N findings** jumps to that policy's
  findings.
- **Search** across policy names, evidence, components, resources, files and owners.
- Loads again on its own every 5 minutes while the window is visible; **↻** loads now.

It only reads. It never changes a policy or a finding.

## Requirements

| | |
|---|---|
| **Herdr** | The desktop app, any version with mods. |
| **Python 3.9+** | As `python` on Windows, `python3` on macOS and Linux. Standard library only. |
| **Claude Code** | Signed in to the StackRails MCP server (see below). The panel uses that sign-in. |
| **git** | To name the repos in a space from their `origin` remote. |

### Sign Claude Code in to StackRails

If you already use StackRails from Claude Code, you are done. Otherwise, add the server and sign in:

```sh
claude mcp add --transport http stackrails https://mcp.stackrails.ai
```

Then run `/mcp` inside Claude Code, choose **stackrails** and sign in with your StackRails account.

## Install

**Ask your agent.** In any Herdr terminal, ask Claude Code (or another agent):

> Add the Herdr mod from https://github.com/StackRailsAI/herdr-addon

Herdr's agent instructions cover installing a shared mod: it reads the files, tells you what the
mod reaches, copies `mods/stackrails/` into your Herdr home and checks it.

**Or by hand:**

```sh
git clone https://github.com/StackRailsAI/herdr-addon.git
# macOS / Linux
cp -r herdr-addon/mods/stackrails ~/.config/herdr-app/mods/
# Windows (PowerShell)
Copy-Item -Recurse herdr-addon\mods\stackrails "$env:USERPROFILE\.config\herdr-app\mods\"
```

Herdr picks the folder up straight away and docks the panel on the right, 360 px wide. Check it with:

```sh
herdr-app check ~/.config/herdr-app/mods/stackrails
```

## Use

- **Open it again** after closing it: command palette (`Ctrl+Shift+P`), then
  **StackRails: open as a tab** or **StackRails: open over the window**.
- **Put it in a layout:** a block with `"content": { "mod": "stackrails" }`, for example as one
  child of a sidebar stack:

  ```json
  { "id": "side-stackrails", "type": "block", "content": { "mod": "stackrails" } }
  ```

- **Scope:** *This space · repos* shows findings whose component, resource or file path names one
  of the space's repos. *Whole org* shows them all. The panel remembers your choice.
- **Fix with Claude:** the new tab opens in the active space, named `Fix · <policy>`. Watch it
  like any other agent in Herdr.

## Configuration

By default the panel uses the StackRails server Claude Code is signed in to. If you are signed in
to more than one, it takes production (`https://mcp.stackrails.ai`) first, then whichever
sign-in lasts longest. To pick one yourself, either:

- set `STACKRAILS_MCP_URL` in the environment Herdr starts with, or
- put a `config.json` beside the mod's files:

  ```json
  { "server": "https://mcp.stackrails.ai" }
  ```

The header shows your org's name, plus the environment when it is not production (for example
`Acme · stage`).

## How it works

`main.js` is the panel. Every load it runs `stackrails.py`, which:

1. reads Claude Code's saved StackRails sign-in from `~/.claude/.credentials.json`;
2. opens an MCP session with that server over streamable HTTP;
3. calls the `rules` tool: `action=list` for the policies (in pages) and `action=violations` for
   up to 1,000 open findings, ordered by severity;
4. prints one JSON object, which the panel renders.

To match a space to its repos, the panel runs `git remote get-url origin` in the space folder and
in each folder one level inside it.

## Security and privacy

- **Your sign-in stays where it is.** The helper reads Claude Code's access token for StackRails
  and sends it only to that StackRails server. It never writes it anywhere, never logs it and
  never refreshes it.
- **It talks only to StackRails.** The only network calls go to the server you are signed in to.
- **Programs it runs:** `python` (the helper), `git` (repo names), and your system's URL opener
  (`explorer`, `open` or `xdg-open`) for *Open in portal*. *Fix with Claude* opens a Herdr tab
  running `claude`.
- **What it reads outside its folder:** `~/.claude/.credentials.json` and the git remotes of the
  active space.
- **Read-only:** it changes no policy, finding or file. Only the Claude tab you start with *Fix
  with Claude* edits code, under your normal Claude Code permissions.

## Troubleshooting

| You see | Do this |
|---|---|
| *Claude is not signed in to StackRails* | Run `/mcp` in Claude Code, choose **stackrails**, sign in. Press ↻. |
| *The StackRails sign-in has expired* | Ask Claude Code any StackRails question (it renews the sign-in), then press ↻. |
| *StackRails answered 401* or *403* | Sign in again with `/mcp`. A 403 can also mean your role cannot read policies. |
| *No findings for … in …* | StackRails has not indexed these repos, or names them differently. Use **Show the whole org**. |
| *Could not load* and `python` not found | Install Python 3.9+ and make sure `python` (Windows) or `python3` is on the PATH Herdr starts with. |
| The panel says *could not be re-rendered* | A file was saved mid-edit. Save it again, or run `herdr-app status` to see the error. |
| Wrong org or environment | Set `STACKRAILS_MCP_URL` or `config.json` (see Configuration). |

## Uninstall

Delete the folder, and the `stackrails` block from any layout you added it to:

```sh
rm -rf ~/.config/herdr-app/mods/stackrails
```

## Files

| File | What it is |
|---|---|
| `mods/stackrails/main.js` | The panel. |
| `mods/stackrails/stackrails.py` | Loads policies and findings over MCP. |
| `mods/stackrails/mod.json` | Where it docks first, and its command palette entries. |
| `mods/stackrails/*.svg` | Its icons. The chevrons are from [Lucide](https://lucide.dev) (ISC). |
| `RECIPE.md` | The brief to build this mod from scratch, in Herdr's sharing format. |
| `preview.png` | The screenshot above. |
| `LICENSE` | MIT. |

## License

[MIT](LICENSE). Copyright (c) 2026 StackRails.
