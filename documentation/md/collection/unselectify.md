## Details

Making an element unselectable means:

- Its own selection state is immutable for user gestures (neither tapping the element nor box selection changes that element's selection state; in `'single'` selection mode without a multiple-selection modifier key, box selection still unselects other selectable elements outside the box).
- The element still intercepts pointer events unless styled with `events: no`, so tapping an unselectable element does not pass through to elements behind it or the background. Note that `unselect()` skips elements with `selectable` set to `false`, so a `tap` listener calling `cy.elements(':selected').unselect()` clears only selected elements that remain selectable (restore selectability first, e.g. `.selectify().unselect().unselectify()`, to deselect unselectable elements).

## Examples

```js
cy.$('#j').unselectify();
```