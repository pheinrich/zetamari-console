'use client'
import { createContext, useState } from 'react'

// Config Imports
import themeConfig from '@configs/themeConfig'

// Hook Imports
import { useObjectCookie } from '@core/hooks/useObjectCookie'

// Initial Settings Context
export const SettingsContext = createContext(null)

const defaultSettings = {
  mode: themeConfig.mode,
  skin: themeConfig.skin,
  semiDark: themeConfig.semiDark,
  layout: themeConfig.layout,
  navbarContentWidth: themeConfig.navbar.contentWidth,
  contentWidth: themeConfig.contentWidth,
  footerContentWidth: themeConfig.footer.contentWidth,
  primaryColor: themeConfig.primaryColor
}

// Only these two are a person's own to choose, so they're all that's read
// from the cookie: older cookies also hold what the theme customizer set
// (colors, skin, widths, a horizontal layout), which no longer applies.
const ownSettings = cookie => ({
  ...(['system', 'light', 'dark'].includes(cookie?.mode) && { mode: cookie.mode }),
  ...(['vertical', 'collapsed'].includes(cookie?.layout) && { layout: cookie.layout })
})

// Settings Provider
export const SettingsProvider = props => {
  const [settingsCookie, updateSettingsCookie] = useObjectCookie(themeConfig.settingsCookieName, props.settingsCookie)

  const [settings, setSettings] = useState({ ...defaultSettings, ...ownSettings(settingsCookie) })

  const updateSettings = changes => {
    setSettings(prev => {
      const next = { ...prev, ...changes }

      updateSettingsCookie(ownSettings(next))

      return next
    })
  }

  return <SettingsContext.Provider value={{ settings, updateSettings }}>{props.children}</SettingsContext.Provider>
}
