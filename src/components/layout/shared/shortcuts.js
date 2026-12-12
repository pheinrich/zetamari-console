// The navbar's Shortcuts popup (ShortcutsDropdown.jsx), in both layouts.
// Icons match the side menu's. A shortcut's `view`, if any, sets the
// destination's saved list view (hooks/useTableViewState.js) as it's
// clicked: {key, view: stored => the part of it to change}, `stored`
// being what's saved for `key` now (undefined if nothing is).
const shortcuts = [
  {
    url: '/pipeline',
    icon: 'ri-layout-grid-line',
    title: 'Update Production',
    view: {key: 'pipeline', view: () => ({tab: 'phases'})},
  },
  {
    url: '/shipments',
    icon: 'ri-box-3-line',
    title: 'Hand Off',

    // Back to the first page too - wherever it was may be past the end
    view: {
      key: 'shipments',
      view: stored => ({
        filters: {...stored?.filters, step: 'open'},
        ...(stored?.pagination && {pagination: {...stored.pagination, pageIndex: 0}}),
      }),
    },
  },
  {
    url: '/orders/new',
    icon: 'ri-shopping-bag-3-line',
    title: 'Create Order',
  },
  {
    url: '/live-classes/new',
    icon: 'ri-graduation-cap-line',
    title: 'Create Class',
  },
]

export default shortcuts
