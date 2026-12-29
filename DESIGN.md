# Design: Ultraviolet

One violet, flat surfaces, pill controls. Tokens live in `frontend/src/app/globals.css` (both themes) and `frontend/tailwind.config.ts`. Only token colours exist as classes; never write a colour in a component.

## Colour
- `ground` page, `panel` surface, `raised` active row. `ink`, `ink-soft`, `muted` for text. `line` for quiet dividers.
- `accent` marks the main action, the chosen tab and filled bars. `accent-soft` is the empty part of a bar.
- `bad` only for errors and for deleting or disconnecting.
- `field` is the Pro panel and `picture` the drawn thumbnail; both look the same in the two themes.
- No gradients, glows, shadows or glass.

## Type
- Outfit for headings, labels and controls; Onest for reading text.
- The app's own words are lower case through CSS. Source text stays in sentence case. Anything a person or the AI wrote keeps its capitals (`own-words`).
- Numbers use `tabular-nums`. No small labels in tracked capitals.

## Parts (`frontend/src/components/ui`)
- `VideoPreview`: title and thumbnail plan as viewers meet them. The centre of the generator.
- `Lane`: how much of a limit is used, always with the numbers beside it as text.
- `Tabs`, `Dialog`, `Confirm`, `CopyButton`, `Notice`, `Empty`, `Arrive`, `Mark`.
- Every screen has one `h1` and its loading, empty, error and full state.
- Never show an invented number. Without a connected channel, offer to connect it.

## Motion (`frontend/src/lib/motion.ts`)
- GSAP, `transform` and `opacity` only. Lists arrive within 0.3 s of stagger, pills slide, bars fill, the preview morphs.
- Every animation checks `reducedMotion()`; the content is complete without it.
