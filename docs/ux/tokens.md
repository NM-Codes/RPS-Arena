# Design tokens

Source of truth: `src/styles/tokens.css` (Tailwind v4 `@theme`), imported by `src/styles/globals.css`.
Each `--color-*` token becomes a utility (`bg-surface`, `text-muted`, `border-accent`, ...).

The prototype is dark only (`:root { color-scheme: dark }`). There is no light theme.

## Colour

| Token | Value | Used for |
| --- | --- | --- |
| `bg` | `#0b0d12` | Page background |
| `surface` | `#151a24` | Cards, list rows, inputs, timer track |
| `text` | `#e8ebf2` | Body text |
| `muted` | `#9aa4b8` | Secondary text, hints, labels |
| `accent` | `#f5a524` | Primary action, headings on reveal/results, timer bar, "your pick" |
| `modifier` | `#a78bfa` | Round modifier banner and "AI" badge. Violet keeps it distinct from the accent. |
| `win` | `#34d399` | "You" badge, your row highlight, locked-in dot, "Winner" badge |
| `danger` | `#f87171` | Errors, last 5 seconds of the timer |

Aliases (`background`, `foreground`, `muted-foreground`, `border`) exist only so the vendored beUI bottom sheet (currently unused)
picks up the arena palette. Do not use them in new app code.

Why: a dark, low-glare palette with one warm accent. Meaning is never carried by colour alone: states also have
text (`You`, `AI`, `Winner`, "locked in" / "still choosing" for screen readers, "Your pick" label, signed numbers).

Contrast: the comment in `tokens.css` claims the text/background pairs meet WCAG AA (4.5:1). That was **not
measured** in this task, so treat it as unverified. `accent`, `win` and `danger` on `surface` and `modifier` on
`surface` were also not measured.

## Other tokens in `globals.css`

`globals.css` also contains shadcn/beUI-style variables (`--neon`, `--success`, `--warning`, `--glass-*`,
`--border-strong`, marquee/shimmer animations, light and `.dark` values). They come with the vendored beUI
setup and are not used by the arena screens. Candidates for cleanup.

## Type

No custom font and no type-scale tokens. `body` uses `font-family: system-ui, sans-serif`. Sizes are Tailwind
defaults, used consistently:

- Page `h1`: `text-3xl` to `text-4xl`, bold. Game screen `h1` is `text-2xl`.
- Section headings: `text-lg font-semibold`, or small uppercase `text-sm tracking-[0.2em]` labels.
- Body and hints: `text-base` / `text-sm text-muted`. Form inputs are `text-base` (16px) so iOS does not zoom.
- Numbers (timer, scores, room code): `font-mono`, with `tabular-nums` so digits do not jitter.

## Spacing and layout

No custom spacing tokens; Tailwind's 4px scale is used.

- Screens: `main` with `mx-auto`, `max-w-lg` (lobby), `max-w-2xl` (rules), `max-w-3xl` (reveal/results,
  `Screen`), `max-w-6xl` (game), `px-4`, `min-h-dvh`.
- Vertical rhythm: `gap-6` / `gap-8` between sections, `gap-2` / `gap-3` inside lists.
- Touch targets: buttons and inputs `min-h-11` (44px); move buttons `min-h-24`.
- One breakpoint matters: `lg` (1024px). On the Reveal screen the Scores panel sits below the result under it and
  is a fixed 22rem column beside it at or above it. The Game screen is a single column at every width.

## Motion

`globals.css` shortens animations and transitions to 0.01ms under `prefers-reduced-motion: reduce`.
`DistributionBar` also skips its grow-in via `usePrefersReducedMotion`. Easing curves (`--ease-out`,
`--ease-in-out`, `--ease-drawer`) are for the vendored bottom sheet (currently unused).
