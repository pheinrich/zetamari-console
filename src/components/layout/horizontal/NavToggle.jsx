// Component Imports
import NavbarTooltip from '@components/layout/shared/NavbarTooltip'

// Hook Imports
import useVerticalNav from '@menu/hooks/useVerticalNav'
import useHorizontalNav from '@menu/hooks/useHorizontalNav'

const NavToggle = () => {
  // Hooks
  const { toggleVerticalNav } = useVerticalNav()
  const { isBreakpointReached } = useHorizontalNav()

  // Toggle Vertical Nav
  const handleClick = () => {
    toggleVerticalNav()
  }

  return (
    <>
      {/* <i className='ri-menu-line' onClick={handleClick} /> */}
      {/* Comment following code and uncomment this code in order to toggle menu on desktop screens as well */}
      {isBreakpointReached && (
        <NavbarTooltip title='Menu'>
          <i className='ri-menu-line cursor-pointer' onClick={handleClick} />
        </NavbarTooltip>
      )}
    </>
  )
}

export default NavToggle
