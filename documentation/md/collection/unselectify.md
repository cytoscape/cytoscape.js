## Details

Making an element unselectable means:

- Its own selection state is immutable for user gestures (neither tapping the element nor box selection changes that element's selection state; in `'single'` mode without a multiple-selection modifier key, mouse box selection still unselects other selectable elements outside the box, whereas three-finger touch box selection leaves previously selected elements outside the box selected).
- The element still intercepts pointer events unless styled with `events: no`, so tapping an unselectable element does not pass through to elements behind it or the background. Note that `unselect()` skips elements with `selectable` set to `false` (and is a no-op while `cy.autounselectify()` is enabled), so a `tap` listener calling `cy.elements(':selected').unselect()` clears only selected elements that remain selectable (with `autounselectify` disabled, filter to `:unselectable` elements first—for example `cy.elements(':selected:unselectable').selectify().unselect().unselectify()`—to deselect unselectable elements without changing selectable ones).

## Examples

```js
cy.$('#j').unselectify();
```