# ADR-002: Design token layer

## Status

Accepted for implementation (Phase 2 kickoff).

## Context

The web theme grew organically: `web/app/globals.css` carries two stacked `:root` token blocks (early defaults superseded by the mobile-first social direction), hardcoded colors in a few rules, and ad-hoc sizes sprinkled across component CSS. Phase 2 (design system + Spatial redesign) needs a single, addressable source of truth for theme values, without breaking the current 2D chat and without a visual change.

## Decision

Introduce `web/app/tokens.css` as the canonical token layer, imported in `web/app/layout.tsx` immediately after `globals.css` so it wins the cascade:

- All values are exposed as `--ds-*` custom properties (surfaces, text, brand, semantic colors, lines, glass, typography, 4px spacing grid, radii, motion, z-layers).
- The existing shadcn/theme variables (`--background`, `--primary`, `--border`, `--glass`, …) are re-pointed to the tokens with **identical effective values** — the change is visually a no-op today, but every themed value is now addressable from one file.
- Tailwind's `@theme inline` mapping in `globals.css` resolves `--color-*` utilities through these runtime variables, so re-pointing flows through all utilities automatically.
- `prefers-reduced-motion` zeroes the motion tokens at the token level instead of per-component.

New UI work must consume `--ds-*` tokens (directly or through the existing shadcn component set in `web/components/ui/`); hardcoded colors/sizes in new code are not allowed.

## Consequences

- One file to change the theme; later spatial redesign (R3F layer) reads the same tokens.
- Zero visual diff today — verified by production build and the `auth-lifecycle` e2e regression.
- Old hardcoded values in legacy CSS remain until touched; migration is incremental, token-by-token.
