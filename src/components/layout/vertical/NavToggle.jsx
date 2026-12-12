'use client'

// Component Imports
import NavbarTooltip from '@components/layout/shared/NavbarTooltip'

// Hook Imports
import useVerticalNav from '@menu/hooks/useVerticalNav'

const NavToggle = () => {
  // Hooks
  const { toggleVerticalNav, isBreakpointReached } = useVerticalNav()

  const handleClick = () => {
    toggleVerticalNav()
  }

  return (
    <>
      {/* <i className='ri-menu-line cursor-pointer' onClick={handleClick} /> */}
      {/* Comment following code and uncomment above code in order to toggle menu on desktop screens as well */}
      {isBreakpointReached && (
        <NavbarTooltip title='Menu'>
          <i className='ri-menu-line cursor-pointer' onClick={handleClick} />
        </NavbarTooltip>
      )}
    </>
  )
}

export default NavToggle
