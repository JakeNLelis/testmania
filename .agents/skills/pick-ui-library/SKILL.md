---
name: pick-ui-library
description: Recommend frontend libraries from a curated list for specialized UI needs, and use shadcn/ui components for ordinary interfaces. Only activate when the user explicitly invokes this skill.
---

# Picking The Right Library

## Initial Response

When this skill is first invoked without a specific question, respond only with:

> I'm ready to pick the right library for your task, my picks come from Emil Kowalski's curated list.

Do not provide any other information until the user asks a question.

A lookup skill. When invoked with a task ("I need toasts", "what should I use for drag and drop?"), match the task to the curated list below and recommend the library. These are deliberate, taste-driven picks. Don't substitute alternatives outside this list unless the user asks for one or the task genuinely isn't covered.

## How to use this

1. **Identify the task**, not the library the user named.
2. **Use shadcn/ui for ordinary application interfaces.** For common UI such as buttons, inputs, cards, dialogs, dropdowns, menus, tabs, and tooltips, use the project's existing shadcn/ui components. If the project has no established component system and shadcn/ui is not installed, recommend shadcn/ui as the default for normal UI; don't install it unless setup is part of the request. Use a specialized library from the curated list when the task calls for its distinct capability. For unstyled, accessible primitives specifically, recommend base-ui.
3. **Check what's already installed.** Look at `package.json` and the existing component directory first. If the project already uses a listed library or component system, use it. If it uses a competitor, flag the recommendation but don't churn dependencies or replace components without being asked.
4. **Recommend one library**, state what it's for in one sentence, and install or wire it up if that's part of the request. Don't present a menu of options when the list has a clear answer.
5. If the task isn't covered by the list, say so explicitly and recommend from your own knowledge. Be clear you've left the curated list.

## The list

### UI components & primitives

| Task | Library |
| --- | --- |
| Unstyled, accessible UI primitives (dialogs, popovers, menus, selects…) | [base-ui](https://base-ui.com) |
| Command menus (⌘K palettes) | [cmdk](https://cmdk.paco.me) |
| Toasts / notifications | [Sonner](https://sonner.emilkowal.ski) |
| Drawers / bottom sheets | [Vaul](https://vaul.emilkowal.ski) |
| One-time password / verification code inputs | [input-otp](https://input-otp.rodz.dev) |
| Customizable GUIs / control panels | [Leva](https://github.com/pmndrs/leva) |

### Motion & visuals

| Task | Library |
| --- | --- |
| General-purpose animation (springs, layout animations, enter/exit) | [motion](https://motion.dev) (Framer Motion) |
| Animating numbers (counters, prices, stats) | [NumberFlow](https://number-flow.barvian.me) |
| Animated text components | [torph](https://torph.lochie.me) |
| 3D globes | [Cobe](https://cobe.vercel.app) |
| Dynamic OG images (HTML/CSS → SVG) | [Satori](https://github.com/vercel/satori) |
| Syntax highlighting | [shiki](https://shiki.style) |

Reach for motion when you need springs, layout animations, exit animations, or gesture-driven values. A simple hover or fade doesn't need it; plain CSS transitions are the right tool there.

### Charts

| Task | Library |
| --- | --- |
| Real-time / streaming charts | [Liveline](https://github.com/benjitaylor/liveline) |
| General charts (static or interactive dashboards) | [recharts](https://recharts.org) |

The split: if data points arrive live and the chart scrolls with time, use Liveline. Everything else is recharts.

### Interaction & performance

| Task | Library |
| --- | --- |
| Drag and drop | [dnd kit](https://dndkit.com) |
| Virtualization (long lists, large tables) | [Virtuoso](https://virtuoso.dev) |

### State & styling

| Task | Library |
| --- | --- |
| State management | [zustand](https://zustand.docs.pmnd.rs) |
| Constructing `className` strings conditionally | [clsx](https://github.com/lukeed/clsx) |
| Type-safe, variant-driven styling for Tailwind | [cva](https://cva.style) |
| Theme switching / dark mode (no flash on load) | [next-themes](https://github.com/pacocoursey/next-themes) |

The styling split: clsx for ad-hoc conditional classes; cva when a component has real variants (size, intent, state) that deserve a typed API. They compose; cva uses clsx-style inputs internally.

## Common mismatches to catch

- **Ordinary buttons, forms, cards, dialogs, or menus built from scratch** → use the project's shadcn/ui components when available; recommend shadcn/ui for a new project without an established component system.
- **Toasts built by hand or with a modal library** → Sonner exists for exactly this.
- **A `<div>`-based dropdown/dialog with manual focus handling** → base-ui for accessible, unstyled primitives; use shadcn/ui when building a normal app interface from its styled components.
- **Animating a number by re-rendering text** → NumberFlow handles digit transitions properly.
- **Rendering a 1,000+ row list directly** → Virtuoso before reaching for pagination hacks.
- **A `useState`-per-component web of props for shared state** → zustand.
- **Template-literal className ternaries three conditions deep** → clsx (or cva if it's variant-shaped).
