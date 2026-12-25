# Wingwright design system

## Hangar (`css/hangar.css`, active while `body` has the class `hangar`)
The aircraft fills the screen and is itself the control. Type is Saira, narrow for titles and numbers.

| Colour | Value | Meaning |
|---|---|---|
| Primer green | #c5cd4d | Fit to fly |
| Tag red | #c62f1d | Grounded |
| Deep green | #1f2a1b | Text and main buttons |

Sliders look like steel rules with a red pointer. Everything below describes the engineering bench.

Engineering-workstation interface for an Operate-mode tool. The look is a CAD or flight-test workstation: light, cool-grey chrome around a graphite model window. Data comes first and decoration is minimal.

## Scene
An engineer at a desk in office light, comparing a modified aircraft against its baseline over a long session. Light chrome keeps dense tables readable. The model window stays dark so the 3D lift map and labels have contrast.

## Colour (Restrained: neutrals plus one accent)
| Token | Value | Role |
|---|---|---|
| `--chrome` | #d9dde2 | 1 px gutters between panes |
| `--pane` | #f4f5f7 | working surfaces |
| `--pane-2` | #e7eaee | toolbars, tab bar, section headers |
| `--field` | #ffffff | inputs, chart plates |
| `--line` / `--line-2` | #bfc5cc / #dce0e4 | rules |
| `--ink` / `--ink-2` / `--ink-3` | #14171b / #39414b / #5b6570 | text, 3 levels (ink-3 ≥ 4.5:1 on pane) |
| `--mod` / `--mod-line` | #b93c0a / #e0560f | modified aircraft, current selection, changed inputs (text / lines) |
| `--base` | #3f5d7a | baseline values and dashed baseline series |
| `--good` / `--bad` / `--warn` | #16703e / #b3261e / #8a5a00 | better, worse, caution |
| `--head` | #15181c | title bar, model window, title block |

The accent is used only for the modified aircraft, the selected tab, primary action and changed inputs. It is never decoration.

## Type
One system UI family (Segoe UI Variable on Windows), 13 px base, steps 11 / 12 / 12.5 / 13 / 15 / 16 px. Tables and inputs use tabular numerals. There is no monospace and no uppercase-tracked labels.

## Layout
- Desktop: a sticky 44 px title bar, then a grid of Modifications (296 px, sticky, own scroll) | model window (60vh) over the analysis dock | Key results and Checks (280 px, sticky).
- At or below 1280 px: Key results and Checks move under the model as a two-column strip.
- At or below 860 px: everything stacks (model, results, modifications, dock), and the title bar wraps to two rows.
- The dock is a WAI-ARIA tab set. Each tab badge shows how many of its rows differ from the baseline, and "Changed rows only" hides unchanged rows. When the dock is 1150 px wide or more, the datasheet and charts sit side by side; below that, charts go in a two-up grid under the table (container query).

## Components
- Square-cornered controls (2–3 px radius).
- Segmented buttons: the selected segment is filled graphite.
- Tabs: a 2 px accent rule on top, and the selected tab merges into the pane.
- Checks: an 8 px square status marker.
- Title block: a drawing-style bordered table in the model window.
- Motion: 150 ms colour transitions only. `prefers-reduced-motion` removes them.
