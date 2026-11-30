# protolabs-mcp

An MCP server that lets Claude work in the **logged-in protolabs.com experience** by
driving a real Chrome window: open pages, read them, click, fill fields, choose
options and upload CAD files.

Built on the [Claude connector quickstart](https://claude.com/docs/connectors/building/quickstart):
Node, `@modelcontextprotocol/sdk`, and a stateless Streamable HTTP endpoint at `/mcp`.
Protolabs has no public API, so the server uses Playwright to drive the pages themselves.

```
Claude ──Streamable HTTP /mcp──▶ server.mjs ──Playwright──▶ Chrome ──▶ *.protolabs.com
```

## Safety model

- **You sign in, not Claude.** `login` opens a visible Chrome window, and you type
  your credentials there. No tool reads or acts on `identity.protolabs.com`, and
  `fill` refuses password, card and one-time-code fields. The sign-in is kept in
  `.browser-profile/` (gitignored), so you only sign in again when the session expires.
- **No orders are placed.** No tool submits an order, and `click` refuses any control
  labelled like *Complete Order*, *Place order*, *Pay*, *Purchase* or *Buy now*. Claude
  can reach the checkout page; a person clicks **Complete Order**.
- **Nothing is removed by accident.** `click` refuses buttons with no label, and
  *Remove/Delete/Archive/Cancel* controls need `confirm: true`, which Claude may set only
  when you asked for that specific removal.
- **Protolabs only.** Tools act only on `https://*.protolabs.com`.
- **Local only.** The server listens on `127.0.0.1` and holds your live session, so
  don't expose it publicly.

`npm test` covers all of these rules.

## Setup

```bash
cd ~/dev/protolabs-mcp
npm install
npm test
npm start          # protolabs-mcp listening on http://localhost:3000/mcp
```

It needs Node 18+ and Google Chrome. Playwright uses your installed Chrome, so no
browser download is needed.

Connect it to Claude Code. This was done on 2026-11-30 at local scope for this folder:

```bash
claude mcp add --transport http protolabs http://localhost:3000/mcp
claude mcp list    # protolabs: ... ✔ Connected
```

To use it from Claude Code sessions in any folder, add `--scope user` instead.

## Claude Desktop (stdio)

Claude Desktop starts the server itself through `stdio.mjs`: same tools, nothing listening
on the network. It is registered in
`~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
"mcpServers": {
  "protolabs": {
    "command": "/Users/marckermisch/.local/share/fnm/aliases/default/bin/node",
    "args": ["/Users/marckermisch/dev/protolabs-mcp/stdio.mjs"],
    "env": { "PROTOLABS_PROFILE_DIR": "/Users/marckermisch/dev/protolabs-mcp/.browser-profile" }
  }
}
```

- `command` is the full path to Node (installed with fnm; the `default` alias path stays the same across Node upgrades). Desktop doesn't use your shell's PATH.
- Quit and reopen Claude Desktop after changing the config.
- Only one process can use the browser profile at a time, so don't run `npm start`
  (Claude Code over HTTP) while Desktop is using the tools. You'll get a clear error if you do.
- This works in the Desktop app only. claude.ai on the web and mobile can't reach a server on your Mac.

## Using it

1. Ask Claude to sign you in to Protolabs. It calls `login`, and Chrome opens on the
   sign-in page.
2. Sign in in that window. Claude confirms with `session_status`.
3. Ask for what you need, for example "upload ~/parts/bracket.step and get me a quote
   in aluminum 6061, qty 25" or "what's the status of my recent orders?".

## Tools

**Task tools** (read-only, one call each, structured JSON; addresses, phone numbers and
payment details are left out):

| tool | what it does |
|---|---|
| `list_quotes` | recent quotes: number, project, service, parts, status, last activity |
| `get_quote` | parts with process, material, finish, size, status, quantity, prices, delivery dates; totals |
| `get_dfm_feedback` | manufacturing-analysis verdict and text per part (optionally one part) |
| `list_orders` | order history: number, status, items, ordered/shipped dates, total |
| `get_order` | one order's parts, prices, shipments (carrier + tracking) and totals |

**New-quote tools** (change only a draft quote; never check out, order or Request for Quote):

| tool | what it does |
|---|---|
| `start_new_quote` | pick project + service, upload CAD, wait for processing → new quote number and parts |
| `upload_cad` | add CAD files to an existing quote |
| `get_part_options` | a part's configuration fields (Material, Finish, Coating…) with current values and options |
| `configure_part` | set fields (Material first; it unlocks the rest) and quantity |

`get_quote` also returns each part's `action_required` items (e.g. "Choose or dismiss
threading") and `delivery_options` with their price differences.

## Skill: get-a-new-quote

`skills/get-a-new-quote/` walks Claude through a new quote from a CAD file to a priced,
configured quote, confirming choices with you and stopping before checkout.

- Claude Code: linked at `~/.claude/skills/get-a-new-quote` (edits here apply directly).
- Claude Desktop chats: package and save it with
  `python -m scripts.package_skill skills/get-a-new-quote dist` (from the skill-creator
  skill), then save `dist/get-a-new-quote.skill` from the file card or upload it in
  Settings → Capabilities → Skills.

Quotes are found by number (`5560-937`), id or URL. The readers target the app's
`t-sel` test attributes in `src/protolabs.mjs`; if Protolabs renames one, fix it there.

**Browsing tools**, for everything else:

| tool | what it does |
|---|---|
| `login` | opens the Protolabs app in Chrome so you can sign in |
| `session_status` | current URL and whether it looks signed in |
| `open_page` | go to a `*.protolabs.com` URL |
| `read_page` | page text plus a numbered list of buttons, links and fields |
| `click` | click a numbered element: refuses order-committing and unlabeled controls; remove/delete/archive/cancel need `confirm: true` |
| `fill` | type into a numbered field (refuses sensitive fields) |
| `select_option` | pick an option in a `<select>` |
| `upload_file` | upload a CAD file (STEP, IGES, SLDPRT, STL, Parasolid…, ≤150 MB) |
| `screenshot` | screenshot of the current page |
| `close_browser` | close Chrome (the sign-in is kept) |

## Settings (environment variables)

| variable | default |
|---|---|
| `PORT` | `3000` |
| `PROTOLABS_START_URL` | `https://buildit.protolabs.com/` |
| `PROTOLABS_ALLOWED_HOSTS` | `protolabs.com` (subdomains included) |
| `PROTOLABS_SIGNIN_HOSTS` | `identity.protolabs.com` |
| `PROTOLABS_PROFILE_DIR` | `.browser-profile` |
| `PROTOLABS_HEADLESS` | unset (visible window); `1` hides it, but then `login` can't be used |

## Next steps

- Write task tools for creating a quote: upload a part, then configure material,
  finish, quantity and lead time. Today `upload_file`, `fill` and `click` cover this
  step by step.
- `get_dfm_feedback` has only been tried on parts with no advisories. Check its output
  on a part that has warnings.
- Before offering this to other users as a claude.ai connector, it needs per-user
  sessions, connector authentication and public hosting. See
  <https://claude.com/docs/connectors/building/authentication.md>.
