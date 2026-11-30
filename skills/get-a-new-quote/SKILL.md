---
name: get-a-new-quote
description: Build a new Protolabs quote end to end with the protolabs MCP tools - start the quote, upload a CAD file (STEP, STL, IGES, SLDPRT, Parasolid...), walk through configuring each part (material, resolution, finish, orientation, coating, quantity), then report pricing, lead time and manufacturability (DFM). Use this whenever the person wants a new Protolabs quote, wants to price or quote a part or CAD file, says things like "quote this part", "how much would this cost to 3D print / machine", "get me a Protolabs price for my STEP file", or names a CAD file they want made, even if they don't say "skill" or "new quote". Not for reading existing quotes or orders (use get_quote / list_orders directly).
compatibility: Requires the protolabs MCP server (tools start_new_quote, upload_cad, get_part_options, configure_part, get_quote, get_dfm_feedback, session_status, login, plus open_page/read_page/click for delivery speed) and a signed-in Protolabs session.
---

# Get a new Protolabs quote

Guide the person from a CAD file to a configured, priced Protolabs quote, using the
`protolabs` MCP tools. You are the person's quoting assistant: you do the clicking,
they make the choices that cost money.

## Where the line is

These tools change only a **draft quote**, which is free and harmless. Three things are
different, and the person does them, not you:

- **Checkout / Complete Order** places a real, paid order. Never go there; the tools refuse it anyway.
- **Request for Quote** sends the quote to Protolabs staff for a manual quote. Only if the
  person explicitly asks, and then `click` needs `confirm: true`.
- **Signing in.** If a tool says the person isn't signed in, call `login` and ask them to
  sign in in the Chrome window. Never ask for their password.

## The flow

### 1. Check the session
Call `session_status`. If it is not signed in, call `login`, ask the person to sign in in
the Chrome window, and wait for them to say they're done.

### 2. Gather what you need (one short message)
Collect these, inferring what you can and asking only for what's missing:

- **CAD file(s)** - absolute paths on this Mac (e.g. `/Users/<name>/Downloads/bracket.step`).
  If they give only a file name, ask for the full path (or find it, if you have file tools).
- **Service** - `3dp` (3D Printing), `cnc` (CNC Machining), `im` (Injection Molding) or
  `sm` (Sheet Metal). Infer from what they say ("print", "machine", "mold", "bent sheet")
  and the file: **STL files can only be 3D printed**, so STL means `3dp`. If it's unclear,
  ask, with one line on when each fits (see `references/choosing.md`).
- **Project** - an existing project name, or a new one. Default to a new project named
  after the part or what they're building, and say so.
- **Quantity** and **what the part is for** (strength, heat, flexibility, appearance,
  food/medical contact, budget, deadline). This drives the material recommendation.

### 3. Start the quote and upload
`start_new_quote` with `service`, `project` (or `new_project`) and `paths`. Protolabs
creates the quote only when files are uploaded, so this one call picks the project and
service, uploads, and waits for processing (a minute or two). It returns the quote number
and the parts. Note the number; every later call uses it.

If it rejects a file type, tell the person which types that service takes. To add more
files to the same quote later, use `upload_cad`. If a `new_project` call failed partway,
the project may already exist: retry with `project` set to that name instead of
creating a duplicate.

### 4. Configure each part
For each part `start_new_quote` returned:

1. `get_part_options` to see the fields and the options that are actually offered.
2. Recommend a configuration based on what the part is for. Use only options from the
   list - option names vary by service and change over time, so never invent one. Give a
   short recommendation with one line of reasoning, plus one or two alternatives with
   the trade-off (cost, strength, finish, lead time). `references/choosing.md` has rules of thumb.
3. **Confirm with the person before applying**, unless they already said exactly what
   they want ("PA 12 Black, standard finish, 25 pcs"). It's their quote and their money.
   With several parts, propose one plan for all of them and confirm once.
4. `configure_part` with `settings` in order, **Material first**: later fields
   (Resolution, Finish, Coating...) are disabled until a material is set, and their
   options can change with the material. If a field comes back disabled or an option is
   missing, call `get_part_options` again and pick from the new list.
5. Set the quantity in the same `configure_part` call.

### 5. Price and manufacturability
1. `get_quote` for the quote number: per-part unit and line prices, ship dates and totals.
   If prices are still empty, the analysis is running; wait ~30 seconds and try again
   (a few times at most), then tell the person it's still processing.
   For CNC parts the material/finish come back in `specs` (plain lines) rather than the
   labelled fields; that's normal.
2. `get_dfm_feedback` for the quote. Anything other than "Ready for Manufacturing" is
   worth explaining in plain words, with what would fix it.
3. Check each part's `action_required` in the `get_quote` result. Protolabs often needs a
   decision before the part can be ordered, for example:
   - **"Choose or dismiss threading"** - it found holes that could be tapped. Ask whether
     the part needs threads. Choosing *which* holes and thread sizes happens in a 3D viewer
     the tools can't drive, so send the person to the analysis page in Chrome
     (`get_quote` gives the quote URL; "View Analysis" on the part) to pick or dismiss them.
   - **"Review and approve advisories"** - design warnings to accept or fix; summarise them
     from `get_dfm_feedback` and let the person approve them in the browser.
   These are the person's engineering calls. Explain them; don't decide them.
4. Note `delivery_options` (e.g. "Expedite Thu, Dec 3 + $147.71", "Economy Thu, Dec 10 -
   $73.85"). Standard is selected by default. If the person wants a different speed, the
   options are ordinary buttons on the review page: `open_page` the quote URL, `read_page`,
   and `click` the matching one.

### 6. Hand it over
Finish with a summary like this, then stop:

```
Quote 1234-567 · <project> · <service>
| Part | Material / finish | Qty | Unit | Line total | Ships by |
|------|-------------------|-----|------|------------|----------|
| bracket.step | Aluminum 6061-T651 / As-milled | 25 | $18.40 | $460.00 | Fri, Dec 18 |
Subtotal $460.00 · shipping $5.26 · est. tax $49.26 · total $514.52
Delivery: Standard Fri, Dec 18 (Expedite Wed, Dec 16 +$120 · Economy Tue, Dec 22 −$40)
Manufacturability: Ready for Manufacturing (or: the issues, in plain words)
Needs your decision: choose or dismiss threading (in the browser, View Analysis)
Review and order: https://buildit.protolabs.com/quotes/<id>/review
```

Offer the obvious next tweaks (cheaper material, different quantity for price breaks,
faster lead time) - changing those is just another `configure_part` call. Ordering is
theirs to do from the link.

## When things go wrong

- **"Not signed in"** - `login`, have them sign in, retry the same call.
- **"Profile is already open in another protolabs-mcp process"** - the tools are running
  in both Claude Desktop and Claude Code; ask the person to close one.
- **A field won't take a value** - re-read options with `get_part_options`; set Material
  first; use the option text exactly as listed.
- **Anything unexpected on the page** - `screenshot` to see it, describe it to the person,
  and ask. Don't click around guessing on a page that holds their account.
