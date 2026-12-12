'use client'

import { useState } from 'react'

import Tooltip from '@mui/material/Tooltip'

// A title bar button's tooltip, kept hidden while the menu it opens is
// open (`menuOpen`) so it doesn't sit over the menu - as ModeDropdown's does.
export default function NavbarTooltip( {title, menuOpen = false, children} )
{
  const [hovered, setHovered] = useState( false )

  return (
    <Tooltip title={title} open={hovered && !menuOpen} onOpen={() => setHovered( true )} onClose={() => setHovered( false )}>
      {children}
    </Tooltip>
  )
}
