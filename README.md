# Dock Rehearsal

Facilities teams at laboratories and hospitals can rehearse a large equipment move on a measured plan before move-in day. If the crate is too long for a corner, the load may still fit without it, but removing the crate early can void the warranty and the building decides where and when it is allowed. This page, called the desk below, asks the maker's site and the building's site for those conditions, checks them against the uncrated route and makes a move-in sheet with a source for each instruction.

- **Desk:** https://driedsandwich.github.io/dock-rehearsal/
- **Example manufacturer site:** https://dock-rehearsal-kestrel.vercel.app/
- **Example building site:** https://dock-rehearsal-harborgate.vercel.app/

The three pages run on three separate origins. Both companies and the instrument are fictional.

## One minute, without a key

1. Open the desk. The example load stops at Corner C2, 79 mm short. The round inset magnifies the overlap. Select **Uncrated** to preview the turn while permission is still unconfirmed.
2. Choose **Ask both sites**. Review the two destinations and the exact values, then choose **Allow both reads**.
3. Watch the replies arrive. The desk then selects **Uncrated** and makes one plan. The building supplies the place and hours for uncrating (Bay 2, 07:00–10:00) and the floor protection on 3F. The maker supplies the tilt limit and asks for a photograph of the shock logger.
4. Open **Export move-in sheet** for a print layout or a plain-text download. Close the sheet and select **Undo** to return to the view from before the replies. Open **Sent** to inspect the dispatch times and field names.

**Edit sizes** changes the load footprints, heights, weights, openings and corridor widths. Door checks use the shorter footprint side plus the extra clearance you enter.

## Run locally or stage for hosting

Use Node.js 22.15 or later. The scripts use the built-in Node modules.

```sh
node scripts/set_addresses.mjs --local
node scripts/serve.mjs
```

Open the desk URL printed by the server. The three URLs in `config/addresses.json` use distinct loopback origins and hostnames. In another terminal run `node scripts/check_local.mjs` to confirm that all three sites serve their manifest, network and bridge files with the headers a calling browser needs. Stop the server with Ctrl+C. For the project tests, run:

```sh
node --test "tests/*.test.mjs"
node scripts/set_addresses.mjs --check
```

For publication:

```sh
node scripts/set_addresses.mjs --public
node scripts/set_addresses.mjs --check
node scripts/stage_sites.mjs public-bundle
node scripts/check_local.mjs --public-staged public-bundle
```

Publish `public-bundle/site/` at the desk path in `config/addresses.json`. Publish each folder under `public-bundle/peers/` as the root of its own HTTPS origin. The staged folders include `.nojekyll`, `vercel.json` and `_headers`. Keep the dotfiles in the deployment. The desk uses relative paths and can be served under a project path. Check the live headers before listing the networks. To help other builders find a published network, you can list its URL in the NANDA Index or the Worldwide Agentic Web website list.

The manifest, resolved network, link map, optional discovery files and bridge page need public GET access with `Access-Control-Allow-Origin: *` for this integration. The action bridge must allow framing and its JavaScript files must have JavaScript MIME types. Serve the worker with the CSP in the staged header files. The desk only needs the public artifacts from a peer. Its action code executes on the peer's origin.

## Public reads

Identify an agent network by its base URL followed by the exact network name from its manifest. Resolve the manifest and network at that base, then use its `actions.bridge` to discover and call the read with the action-bridge protocol. [site/peer-browser.mjs](site/peer-browser.mjs) is a complete browser caller. To see the exact files, the action and the entries your own site needs, run:

```sh
node scripts/check_partner.mjs https://dock-rehearsal-kestrel.vercel.app/kestrel_delivery --origin https://your-site.example
```

This reads public files only and ends with `OK` when your origin can call the network. Each read has `effect: "read"` and `callerOrigins: ["*"]`. Examples below show the arguments to the actions.

| Read | Arguments | Example result |
| --- | --- | --- |
| `check_corner` | `{"length":1650,"width":1180,"horizontal":1400,"vertical":1380}` | `{"fits":false,"maxLength":1571.3437596,"margin":-78.6562404,"tooWide":false}` (rounded here) |
| `get_uncrating_terms` | `{"model":"QX-7"}` | Before-placement uncrating allowed indoors in an enclosed area, under 15°, with a shock-logger photograph |
| `get_delivery_rules` | `{"topic":"delivery_rules"}` | Bay 2, 07:00–10:00 building local time, with 6 mm steel plate on 3F |

For the corner read all inputs are millimetres from 1 to 100,000, including decimals. Either footprint edge may be sent as `length`; the smaller becomes the turning width. A negative `margin` is the length shortfall. When the shorter side exceeds either corridor width, `tooWide` is true, the admissible length is zero and `margin` is measured from zero. This read uses only the supplied arguments and keeps no state.

### Publish a compatible peer

Copy [peers/kestrel-instruments](peers/kestrel-instruments) or [peers/harborgate-tower](peers/harborgate-tower) as a starting point. Give it a new published brand and network name in `config/addresses.json` if you build with these scripts. Replace the facts in its `bridge/bridge-actions.js` and the text in its `index.html`, then use the publication commands above and publish the folder at the HTTPS base in the configuration. The manifest must list the exact network, its front agent and resolved JSON. The front agent must list the read as a tool, named `website_` plus the action name (for example `website_get_uncrating_terms`), and the manifest must list that action in `actions.agentTools`. The generated bridge manifest loads `bridge/bridge-actions.js`, whose `registerActions` registers the public read with the schema below. Keep the reply's `source` equal to the manifest's `brand`. A refusal carries a status and a message. A maker refusal also echoes the requested model.

On the desk, choose **Change sites**, enter each brand and exact network URL, and approve the identity check. The check confirms the public declarations. Use **Ask both sites** to review and approve the actual read separately. The new addresses last until the desk tab is closed or reloaded. HTTP is supported for loopback development when the desk also runs on loopback.

**Action input schemas**

```json
{"type":"object","properties":{"model":{"type":"string","minLength":1,"maxLength":48}},"required":["model"],"additionalProperties":false}
```

```json
{"type":"object","properties":{"topic":{"type":"string","enum":["delivery_rules"]}},"required":["topic"],"additionalProperties":false}
```

**Manufacturer result schema**

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["source", "model", "status", "message"],
  "properties": {
    "source": {"type": "string", "minLength": 1, "maxLength": 100},
    "model": {"type": "string", "minLength": 1, "maxLength": 48},
    "status": {"type": "string", "enum": ["ok", "unknown model", "declined"]},
    "message": {"type": "string", "minLength": 1, "maxLength": 480},
    "terms": {
      "type": "object",
      "additionalProperties": false,
      "required": ["permitsUncrating", "enclosedIndoors", "tiltUnderDegrees", "records"],
      "properties": {
        "permitsUncrating": {"type": "boolean"},
        "enclosedIndoors": {"type": "boolean"},
        "tiltUnderDegrees": {"type": "number", "minimum": 0, "maximum": 90},
        "records": {"type": "array", "maxItems": 1, "items": {"type": "string", "enum": ["photo_shock_logger"]}}
      }
    }
  }
}
```

A successful publisher supplies `terms`. A positive tilt limit is required when uncrating is allowed. Omit `terms` on an unknown model or a refusal.

**Building result schema**

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["source", "status", "message"],
  "properties": {
    "source": {"type": "string", "minLength": 1, "maxLength": 100},
    "status": {"type": "string", "enum": ["ok", "declined"]},
    "message": {"type": "string", "minLength": 1, "maxLength": 480},
    "places": {
      "type": "array",
      "maxItems": 30,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["name", "enclosedIndoors", "permitsUncrating", "windows"],
        "properties": {
          "name": {"type": "string", "minLength": 1, "maxLength": 64},
          "enclosedIndoors": {"type": "boolean"},
          "permitsUncrating": {"type": "boolean"},
          "windows": {
            "type": "array",
            "maxItems": 12,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["start", "end"],
              "properties": {
                "start": {"type": "string", "minLength": 5, "maxLength": 5},
                "end": {"type": "string", "minLength": 5, "maxLength": 5}
              }
            }
          }
        }
      }
    },
    "floors": {
      "type": "array",
      "maxItems": 30,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["floor", "protection"],
        "properties": {
          "floor": {"type": "integer", "minimum": 0, "maximum": 200},
          "protection": {
            "type": "array",
            "maxItems": 8,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": ["material", "thicknessMm"],
              "properties": {
                "material": {"type": "string", "minLength": 1, "maxLength": 64},
                "thicknessMm": {"type": "number", "minimum": 0.1, "maximum": 1000}
              }
            }
          }
        }
      }
    }
  }
}
```

A successful result supplies `places` and `floors`. Use increasing same-day `HH:MM` windows in building local time, with a separate window for each allowed period. Use one record per floor. An empty protection list explicitly allows the floor without added protection. The example route requires the 3F record. Omit `places` and `floors` on refusal. The current bridge schemas and action definitions are in [shared/contracts.mjs](shared/contracts.mjs).

## What the desk shares

- The manual rehearsal uses browser memory for all size fields and the drawn plan. It has no login or persistence.
- After approval the maker receives the model number and the building receives the fixed delivery question tag. Browser requests for the public artifacts omit credentials. The reads send zero floor plan fields and zero size fields. **Sent** records action dispatches, including a request whose reply fails, for this tab.
- Chat is optional. The rehearsal itself uses no model and costs nothing. For chat, choose a router and a model and supply your key in **AI model settings**; that provider may charge you, including for follow-up questions answered by a peer agent. Your provider receives typed messages and model-readable tool results, including any values you type in chat and summarized place, time and conditions from the plan. The page keeps the route draft as private context (`sly_data` in the network file) and shares none of it with peer networks. Chat size edits preview the field and value with **Stop**. Chat's delivery helper opens the same per-request approval as the page button.
- The two reads behind **Ask both sites** run on the maker's and the building's own origins. The desk checks each site's published network file, then calls its declared read without an AI model. Another agentic site can also load either network and talk to it with its own model. The static sites do not publish an MCP endpoint.

**Where your key is kept.** **Save and start** saves the key in this browser's `localStorage`, which every page on the same origin shares, and in the tab's `sessionStorage`. On the public site that origin is `driedsandwich.github.io`: scripts on any page there can read the key, including pages outside this project, and our other agentic pages there will use the saved setup. Do not enter a key on a shared computer. To remove it, open **AI model settings** and **Advanced settings**, choose the setup, select **Delete setup**, and close every tab where you entered it. A copy hosted elsewhere shares the key with the pages of its own origin in the same way. The one-minute demo needs no key.

**Which model.** Chat needs a model that can call tools. `gpt-5.5` worked on the public page on December 23, 2026. OpenAI refused `gpt-6-luna` and `gpt-5.6-luna` in our tests: their default reasoning setting does not accept tools through Chat Completions, which this runtime uses. The challenge's default setup, hosted Otari with `alibaba/qwen3.8-flash`, was not tested.

## Delivery follow-ups in chat

Ask “What if the shock logger was tripped?” or “Can we uncrate at 11:00?” The delivery helper sends a short policy question to the relevant example network for an attributed answer. Its instructions exclude floor plans, measurements and personal details. Review the destination and exact question each time. Choosing **Do not contact** skips that call. The peer agent runs in your browser with your selected router and model and can read its own public terms. The manufacturer can report its published photo requirement and whether it has guidance about a tripped logger. The building can check a requested time against its published hours. The two **Ask both sites** public reads supply the inputs used to make or update the plan.

- [Kestrel Instruments network](https://dock-rehearsal-kestrel.vercel.app/kestrel_delivery)
- [Harborgate Tower network](https://dock-rehearsal-harborgate.vercel.app/harborgate_delivery)

These are the published example networks. **Change sites** sets the destinations for the two public reads on the desk. Each example site's home page has a public read you can try without choosing an AI model or entering a key. The local staging commands above serve the desk and both example sites on separate origins for the same flows.

## Scope and Unverified

The route check covers opening widths and a rectangular footprint at a right-angle corner. It does not calculate height clearance, cart envelopes, tilt in motion, wall projections, construction tolerances, floor loads or a continuous path between the three illustrated poses. The move-in sheet records public conditions and its receipt times. It does not schedule a move.

The example uses two sites operated by this project.

**Checked on December 23, 2026, on the public pages.** `check_site.mjs`, the conformance script published by the challenge organizer, reported PASS for the desk. It skipped its real model request, which needs a key of its own. In desktop Chrome the keyless rehearsal reached both sites after approval and produced the plan. The same steps worked with the keyboard alone, and the move-in sheet printed on one page. With `gpt-5.5`, chat ran both reads, asked the building about 11:00 and changed one size.

The keyless rehearsal and the move-in sheet also worked by touch in Chrome on one Android 13 phone. Chat was not tried there.

**Not verified:** the default Otari model, screen readers, iPhones, and any phone other than that one.

## License

Project code is [Apache-2.0](LICENSE). The agent network runs in the page on the challenge organizer's browser runtime, release 0.2.3, copied unchanged with its [license](runtime/LICENSE.txt). The organizer's scripts and templates are also unchanged copies; their [source](vendor/agentify-website/SOURCE.md) and [license](vendor/agentify-website/LICENSE) are in the same folder.
