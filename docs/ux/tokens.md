# Design tokens

Source of truth: `src/styles/tokens.css` (Tailwind v4 `@theme`), imported by `src/styles/globals.css`.
Each `--color-*` token becomes a utility (`bg-surface`, `text-muted`, `border-accent`, ...).

The prototype is dark only (`:root { color-scheme: dark }`). There is no light theme.

## Colour: roles

Each colour has one job. If a new element does not fit a role, it uses the neutral text colours, not a new accent.

| Role | Colour | Token | Use it for | Never for |
| --- | --- | --- | --- | --- |
| 1. Content | white `#ffffff` | `text-white` | Headings (h1, big values such as the room code) | Hints |
| | `#e8ebf2` | `text` | Body text, names, numbers | |
| | `#a7b0c3` | `muted` | Hints, captions, placeholders, table headers | Anything the user must act on |
| 2. Action | yellow `#ffe600` | `accent` | Primary buttons. **Only** this: one yellow button per screen is "the next step". Text on it is `bg`. | Text, badges, decoration, progress |
| 3. State and focus | neon cyan `#00f0ff` | `neon` | Glass edge, hover and selected state, "You" and "Your pick", focus outline, timer bar, step numbers | Body text |
| 4. Labels and meta | pink `#e8689a` | `pop-text` | Small uppercase labels and sub-headings, modifier amount | Large fills |
| | `#c2396b` | `pop` | Modifier banner border and glow (non-text, 3:1) | Text (about 3:1 only) |
| | `#7a1f3d` rosewood | `rosewood` | Fill behind the white "AI" tag (an outside AI agent). Built-in bots get a dashed neutral "Bot" tag instead | Text |
| 5. Result | green `#34d399` | `win` | Winner, locked-in | Selection (that is neon) |
| | red `#f87171` | `danger` | Errors, last 5 seconds of the timer | Decoration |

The dark page and glass surfaces sit under all of this: `#020024` navy with a glimpse of cyan, and `.glass` cards.
`surface` (`#151a24`) is only the solid fallback behind `.glass`.

Reading order the colours create: white heading, then pink label, then muted hint; the only yellow thing is the thing
to press; cyan tells you what is selected or yours.

### Contrast (WCAG 2.2)

Computed, not eyeballed: ratio of the text colour to the worst-case surface it sits on. Worst case is glass over the
brightest part of the page background (page peak `rgb(2 31 64)`, glass sheen at 18 %, navy tint at 55 %), and for
selected cards a 15 % neon wash on top. Requirement: 4.5:1 for text under 18.66px bold or 24px, 3:1 for large text and
for UI boundaries (borders, focus).

| Pair | Ratio | Result |
| --- | --- | --- |
| white on glass | 15.9 | pass |
| `text` on glass | 13.4 | pass |
| `muted` on glass / on selected card | 7.3 / 5.1 | pass (was 4.4 with `#9aa4b8`) |
| `pop-text` on navy / on glass | 6.7 / 5.2 | pass |
| `pop` (`#c2396b`) as text on glass | 3.1 | **fails for text**, so it is used only for borders (3:1 UI) |
| `neon` text on glass / on selected card | 11.3 / 7.9 | pass |
| `win` on glass | 8.3 | pass |
| `danger` on glass | 5.8 | pass |
| `bg` text on yellow button | 16.1 | pass |
| white on rosewood badge | 10.0 | pass |
| neon edge (45 %) on glass | 3.4 | pass (UI component boundary) |

Meaning is never carried by colour alone: states also have text (`You`, `Bot`, `AI`, `Winner`, "Your pick", signed numbers,
"locked in" / "still choosing" for screen readers).

Not yet checked: a full automated audit in the browser (axe or Lighthouse), and the pairs above were computed from the
design values, not measured on screenshots. `prefers-contrast: more` is not handled.

## Glass

`.glass` (in `globals.css`, `@layer components`) is the one surface style, modelled on frosted-card references: a white
gradient sheen over a navy tint (`--glass-tint`, 55 %, keeps text readable), a 1px neon edge at 45 %,
`backdrop-filter: blur(26px) saturate(190%)`, an inner top highlight and a soft shadow. It is layered, so utilities such
as `border-neon`, `border-2` or `bg-neon/10` override it. Cards use `rounded-2xl`; move buttons lift on hover
(`motion-safe` only) and carry a faint tint per move (cyan, yellow, pink; decoration only).

The page background is a dark navy with a glimpse of `#00f0ff`:
`linear-gradient(7deg, #020024 21%, rgb(0 240 255 / 0.13) 49%, #020024 83%)` on `body`, fixed to the viewport. The peak is
dimmed (the source gradient is fully opaque) so text stays readable. There are no decorative shapes. Screens must not set
their own solid background. Fallbacks: a solid `--glass-fill-solid` where `backdrop-filter` is unsupported or with
`prefers-reduced-transparency: reduce`. beUI's own `@utility glass` was removed from `globals.css`; it sat in the
utilities layer and overrode `border-*` utilities.

## Other tokens in `globals.css`

`globals.css` also contains shadcn/beUI-style variables (`--success`, `--warning`,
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
