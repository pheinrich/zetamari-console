// What the navbar's search (⌘K) finds: the console's pages, in the side
// menu's sections and with its icons. `suggested` ones are listed before
// anything is typed.
const data = [
  { name: 'Home', url: '/', icon: 'ri-home-smile-line', section: 'Tools' },
  { name: 'Visualizer', url: '/calculator', icon: 'ri-ruler-2-line', section: 'Tools', suggested: true },
  { name: 'Proposals', url: '/proposals', icon: 'ri-share-line', section: 'Tools' },
  { name: 'Pipeline', url: '/pipeline', icon: 'ri-layout-grid-line', section: 'Tools', suggested: true },
  { name: 'Address Book', url: '/customers', icon: 'ri-contacts-book-line', section: 'Tools', suggested: true },
  { name: 'New Contact', url: '/customers/new', icon: 'ri-add-line', section: 'Tools' },
  { name: 'Inbound Emails', url: '/channel-emails', icon: 'ri-mail-line', section: 'Orders', suggested: true },
  { name: 'Parsed Orders', url: '/channel-orders', icon: 'ri-inbox-line', section: 'Orders', suggested: true },
  { name: 'Accepted Orders', url: '/orders', icon: 'ri-shopping-bag-3-line', section: 'Orders', suggested: true },
  { name: 'New Order', url: '/orders/new', icon: 'ri-add-line', section: 'Orders' },
  { name: 'Shipments', url: '/shipments', icon: 'ri-box-3-line', section: 'Orders', suggested: true },
  { name: 'Calendar', url: '/calendar', icon: 'ri-calendar-check-line', section: 'Events' },
  { name: 'Classes', url: '/live-classes', icon: 'ri-graduation-cap-line', section: 'Events', suggested: true },
  { name: 'New Class', url: '/live-classes/new', icon: 'ri-add-line', section: 'Events' },
  { name: 'Shows', url: '/events', icon: 'ri-calendar-event-line', section: 'Events', suggested: true },
  { name: 'New Show', url: '/events/new', icon: 'ri-add-line', section: 'Events' },
  { name: 'Products', url: '/products', icon: 'ri-shapes-line', section: 'Inventory', suggested: true },
  { name: 'New Product', url: '/products/new', icon: 'ri-add-line', section: 'Inventory' },
  { name: 'Stock', url: '/stock', icon: 'ri-archive-line', section: 'Inventory', suggested: true },
  { name: 'Suppliers', url: '/suppliers', icon: 'ri-truck-line', section: 'Inventory', suggested: true },
  { name: 'New Supplier', url: '/suppliers/new', icon: 'ri-add-line', section: 'Inventory' },
  { name: 'Images', url: '/images', icon: 'ri-image-line', section: 'Inventory' },
  { name: 'Users', url: '/users', icon: 'ri-team-line', section: 'Config' },
  { name: 'Roles', url: '/roles', icon: 'ri-shield-user-line', section: 'Config' },
  { name: 'Permissions', url: '/permissions', icon: 'ri-lock-line', section: 'Config' },
  { name: 'Contours', url: '/contours', icon: 'ri-shape-2-line', section: 'Config' },
  { name: 'Settings', url: '/settings', icon: 'ri-settings-3-line', section: 'Config' }
]

export default data
