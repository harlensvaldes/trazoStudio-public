(() => {
  'use strict';
  // Keep the keyboard gesture synchronous: the route's existing Save button
  // invokes the native file picker in the same activation, without a router.
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== 's') return;
    const save = document.querySelector('.studio-common-header [data-header-file="save"]');
    if (!save) return;
    event.preventDefault();
    if (document.querySelector('dialog[open]')) return;
    if (!event.repeat && !save.disabled) save.click();
  }, true);
})();
