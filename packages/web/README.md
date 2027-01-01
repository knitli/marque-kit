<!--
SPDX-FileCopyrightText: 2026 Knitli Inc.

SPDX-License-Identifier: AGPL-3.0-only
-->

# @knitli/marque-kit-web

The web adapter: Marque's lines on the text of a page's own text boxes. Use it with [`mountLive()`](https://github.com/knitli/marque-kit/blob/main/packages/kit/README.md) from `@knitli/marque-kit`.

```js
import { textBoxes } from '@knitli/marque-kit-web';

const surface = textBoxes(el, { boxes: () => [...el.querySelectorAll('textarea')] });
```

- **Nothing goes into the text for a line.** A textarea can't hold markup, so each box gets a see-through copy of its text on top, and the lines are drawn there. It takes no clicks and screen readers skip it.
- **Each box is one page.** Marque reads them joined by a page break, so two boxes are a two-page document.
- **Corrections can be undone.** A correction in the box the person is typing in goes in the way typing does, so Ctrl+Z takes it back, and the cursor stays with the words it was in.
- **A letter being composed is left alone.** While an input method or a dead key is putting a letter together, Marque corrects nothing. It checks when the letter is done.
- **A space for a missing mark.** With `spaces: true`, a paragraph that has words and no portion mark gets a gold space to type in, once the person has left the paragraph. Typing right in front of it goes into it. The space is in the box only: `read()` and copied text never have it.
- **Colors for the parts of a marking.** With `colors: () => true`, the level, the release list, the owners and the controls each have a color, and banner lines look like banner lines. They are drawn on the copy, so nothing is added to the text and nothing colored is printed. Call `redraw()` when the answer changes.
- `boxes` is asked every time, so the page may add and remove boxes. `resized(box)` runs after Marque writes, for a page that fits a box to its text.
- The box's parent must be positioned (`position: relative`), because the copy is placed inside it. Load `theme.css` and `kit.css` from `@knitli/marque-kit` for the lines.

Not built yet: text a page edits with `contenteditable`, and drawing with the CSS Custom Highlight API ([docs/COMPONENTS.md](https://github.com/knitli/marque-kit/blob/main/docs/COMPONENTS.md), "Inline mark").

Part of the [Marque UI kit](https://github.com/knitli/marque-kit). Needs Node 24 or later.

## License

AGPL-3.0-only, or a Knitli commercial license. See [LICENSE.md](https://github.com/knitli/marque-kit/blob/main/LICENSE.md).
