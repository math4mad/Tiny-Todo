/**
 * The quick-add box lives in one place (the header / the list footer), but the
 * menu item and the ⌘N shortcut are elsewhere. A window event keeps the two
 * apart without lifting the input's state into the store.
 */
export function focusQuickAdd(): void {
  window.dispatchEvent(new CustomEvent('todo:focus-add'))
}
