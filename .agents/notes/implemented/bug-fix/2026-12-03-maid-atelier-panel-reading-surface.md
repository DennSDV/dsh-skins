# Agent Note: maid-atelier panel page reading surface

Status: implemented

## Problem

`maid-atelier` deliberately keeps `--dsw-alias-bg-base` transparent so the palace
and character artwork show through the conversation. The plugin manager page is
also rendered in the `main` seat, and it painted no reading floor of its own, so
list rows, cards and page tabs sat directly on the fixed artwork (#113). Two
smaller defects compounded it: the conversation tab color rules were scoped to
the whole center column and repainted the manager's own tabs with light text on
a light segmented control, and the 60px bottom trim covered the last list row.

## Decision

The fix stays inside `skins/maid-atelier/` and is declarative CSS:

- While `[data-plugin-panel]` or `[data-plugin-detail]` is mounted in the main
  outlet, the center column becomes the positioning context and paints a
  `::before` sheet with `--maid-reading-surface`, a 16px backdrop blur and
  `z-index: 1`. The page root is lifted to `z-index: 2` and gets an opaque
  `--dsw-alias-bg-base` so sticky rows do not show content through them.
- The bottom trim yields with `display: none` on the same two official hooks.
- The conversation tab rules now require
  `header:has([data-conversation-tabs])`, so only the conversation tab strip
  receives the navy-header palette.

`data-plugin-panel` / `data-plugin-detail` are the plugin manager's official
stable attributes, already used by the skin's top-trim yield; no hashed
CSS-module class is involved. The sheet hangs on the column rather than the
page root so switching between keyed pages does not recreate the
`backdrop-filter` and re-sample the whole backdrop.

## Alternatives considered

**Expose read-only panel state through `SkinHooksContext` and project a body
attribute, as v1 did.** Rejected for this fix: the v2 hooks context has no
layout store, and adding one would change a trusted contract consumed by every
hook-capable skin to solve a visual defect whose page already exposes stable
data hooks.

**Add a new `data-dsh-surface="panel"` value to the semantic adapter and
contract.** Rejected as redundant here: the adapter would have to key on the
same official `data-plugin-*` attributes, so the extra package source, build
output and contract version would not add a selector capability the skin does
not already have. Revisit if the host starts mounting main-slot pages without
those hooks.

**Paint the reading floor on `[data-plugin-panel]` itself.** Rejected: a
`backdrop-filter` on the page root becomes the containing block for any
`position: fixed` overlay the page mounts, and the sheet would be recreated
whenever the keyed page root is replaced.

**Include the optional backdrop-scrim slider issue from #113.** Rejected as a
separate product decision: the skin's manifest advertises `backgroundMedia`
but the stylesheet does not consume `--dsw-skin-scrim`, so hiding the slider
needs a skin-center capability signal, not a CSS fix.

## Consequences

`tests/maid-atelier-patches.spec.ts` pins the sheet declarations, both theme
tokens, the page-root stacking/base token, the bottom-trim yield and the
conversation-tab scope. `pnpm test` (846 tests), `pnpm typecheck`,
`pnpm skin-center:check` and `pnpm skin-hooks:check` pass. Light and dark
plugin-manager renders were checked at 1280x800 with the real skin CSS; the
page is readable over the artwork and the last row is not covered.
