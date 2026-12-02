## Details

When enabled, elements remain interactive for pointer events unless styled with `events: no`, so tapping an unselectable element will not fall through to the background or elements underneath to clear selection.

## Examples

Enable:
```js
cy.autounselectify( true );
```

Disable:
```js
cy.autounselectify( false );
```