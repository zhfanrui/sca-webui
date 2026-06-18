# Style Migration Map

This release introduces `ui-*` and `u-*` classes and keeps old selectors for one compatibility cycle.

## Class mapping

- `card` -> `ui-card` (keep `card` temporarily)
- `secondary` -> `ui-btn ui-btn--secondary`
- `danger` -> `ui-btn ui-btn--danger`
- `small` -> `ui-btn ui-btn--sm`
- `small secondary` / `secondary small` -> `ui-btn ui-btn--secondary ui-btn--sm`
- `dashboard-table` -> `ui-table ui-table--dense dashboard-table`
- `standard-table` -> `ui-table standard-table`
- `tab-container` -> `ui-tabs tab-container`
- `tab` + `tab-active` -> `ui-tab` + `is-active` (keep legacy classes during transition)
- `upload-spatial-switch*` -> `ui-switch ui-switch--sm` + `ui-switch__track`
- `de-mode-toggle` / `spatial-toggle-btn` -> `ui-tabs` + `ui-tab` + `is-active`

## Utility classes

- Layout: `u-flex`, `u-flex-col`, `u-items-center`, `u-justify-between`, `u-gap-1/2/3`
- Sizing/spacing: `u-w-full`, `u-flex-1`, `u-mb-1/2/3`, `u-mt-1/2/3`, `u-p-1/2/3`
- Text: `u-text-muted`, `u-text-sm`, `u-text-xs`

## Typography tokens

Use typography variables from [`src/styles/tokens.css`](src/styles/tokens.css) instead of hard-coded sizes:

- Core: `--font-size-2xs/xs/xs-plus/sm/sm-plus/md/lg/xl/2xl/3xl`
- Special: `--font-size-micro`, `--font-size-11`, `--font-size-13`
- Semantic: `--font-size-body`, `--font-size-body-sm`, `--font-size-body-xs`, `--font-size-h1..h6`
- Line heights: `--line-height-tight/snug/base/relaxed`

Rule of thumb:

- `font-size` and `fontSize` should always reference `--font-size-*`.
- Spacing (`margin/padding/gap`) should reference `--space-*` and never `--font-size-*`.
- Prefer semantic heading/body tokens for text hierarchy before raw scale tokens.
