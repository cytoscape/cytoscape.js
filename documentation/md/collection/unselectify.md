## Details

Making an element unselectable means:

- Its selection state is immutable for user gestures (neither tapping the element nor box selection changes global or element selection state).
- The element still intercepts pointer events unless styled with `events: no`, so tapping an unselectable element does not pass through to elements behind it or the background. Use `events: no` (or a `tap` listener calling `cy.elements(':selected').unselect()`) if you want clicks on unselectable elements to deselect or pass through.

## Examples

```js
cy.$('#j').unselectify();
```