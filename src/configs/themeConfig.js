/*
 * `mode` and `layout` are only the defaults: each person's own choice of
 * light/dark and of a pinned or collapsed side menu is kept in the cookie
 * below (@core/contexts/settingsContext.jsx). The rest is the same for all.
 */
const themeConfig = {
  templateName: 'Zetamari',
  homePageUrl: '/dashboards/crm',
  settingsCookieName: 'materio-mui-next-demo-1',
  mode: 'system', // 'system', 'light', 'dark'
  primaryColor: '#8C57FF',
  skin: 'default', // 'default', 'bordered'
  semiDark: false, // true, false
  layout: 'vertical', // 'vertical', 'collapsed'
  layoutPadding: 24, // Common padding for header, content, footer layout components (in px)
  compactContentWidth: 1440, // in px
  navbar: {
    type: 'fixed', // 'fixed', 'static'
    contentWidth: 'compact', // 'compact', 'wide'
    floating: false, //! true, false
    detached: true, //! true, false (This will not work if floating navbar is enabled)
    blur: true // true, false
  },
  contentWidth: 'compact', // 'compact', 'wide'
  footer: {
    type: 'static', // 'fixed', 'static'
    contentWidth: 'compact', // 'compact', 'wide'
    detached: true //! true, false
  },
  disableRipple: false, // true, false
  toastPosition: 'top-right' // 'top-right', 'top-center', 'top-left', 'bottom-right', 'bottom-center', 'bottom-left'
}

export default themeConfig
