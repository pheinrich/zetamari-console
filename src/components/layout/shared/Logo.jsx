'use client'

// Third-party Imports
import styled from '@emotion/styled'

// Hook Imports
import useVerticalNav from '@menu/hooks/useVerticalNav'
import { useSettings } from '@core/hooks/useSettings'

// The black-text logo is for light mode; the white-text one for dark mode.
const LogoImg = styled('img', {
  shouldForwardProp: prop => !['isCompact', 'fill', 'transitionDuration'].includes(prop)
})`
  display: block;
  block-size: auto;
  inline-size: ${({ isCompact, fill }) => (isCompact ? '44px' : fill ? '100%' : '96px')};
  transition: ${({ transitionDuration }) => `inline-size ${transitionDuration}ms ease-in-out`};

  &.logo-dark {
    display: none;
  }

  [data-dark] &.logo-light {
    display: none;
  }

  [data-dark] &.logo-dark {
    display: block;
  }
`

// fill: stretch the logo to the full width of its container (the sidebar header)
const Logo = ({ fill = false }) => {
  // Hooks
  const { isHovered, transitionDuration, isBreakpointReached } = useVerticalNav()
  const { settings } = useSettings()

  // Shrink the logo to fit when the vertical menu is collapsed
  const isCompact = !isBreakpointReached && settings.layout === 'collapsed' && !isHovered

  return (
    <div className='flex items-center min-bs-[24px]'>
      {['light', 'dark'].map(mode => (
        <LogoImg
          key={mode}
          src={mode === 'light' ? '/images/zetamari-logo.png' : '/images/zetamari-logo-dark.png'}
          alt='Zetamari'
          className={`logo-${mode}`}
          isCompact={isCompact}
          fill={fill}
          transitionDuration={transitionDuration}
        />
      ))}
    </div>
  )
}

export default Logo
