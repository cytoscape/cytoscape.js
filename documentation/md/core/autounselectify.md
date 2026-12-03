## Details

When enabled, elements still intercept pointer events unless styled with `events: no`, so tapping an element will not fall through to elements underneath or the background. Note that `events: no` only allows pointer events to pass through: elements selected before `autounselectify(true)` was enabled cannot be cleared by tapping the background (or calling `.unselect()`) while `autounselectify` remains enabled.

## Examples

Enable:
```js
cy.autounselectify( true );
```

Disable:
```js
cy.autounselectify( false );
```