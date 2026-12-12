'use client'

import Chip from '@mui/material/Chip'
import Tooltip from '@mui/material/Tooltip'

import classnames from 'classnames'

// A status shown by its icon, in its colour - a Remix icon class and a
// theme colour name (info, success, secondary, error). The icons' colours
// as whole class names: Tailwind only builds classes it finds written out.
const TEXT_COLORS = {info: 'text-info', success: 'text-success', secondary: 'text-secondary', warning: 'text-warning', error: 'text-error'}

const ICON_SIZES = {small: 'text-lg', medium: 'text-[22px]'}

// Just the icon, as a table shows a status: named (`label`) in a tooltip,
// with `detail` (e.g. why it failed) beneath, given one
export function StatusIcon( {label, icon, color, detail, size = 'medium'} )
{
  return (
    <Tooltip title={detail ? <>{label}<br />{detail}</> : label}>
      <i className={classnames( icon, TEXT_COLORS[color], ICON_SIZES[size], 'align-middle' )} role='img' aria-label={label} />
    </Tooltip>
  )
}

// The icon then the name, as a picker shows a status
export function StatusLabel( {label, icon, color} )
{
  return (
    <span className='inline-flex items-center gap-2 align-middle'>
      <i className={classnames( icon, TEXT_COLORS[color], 'text-xl shrink-0' )} aria-hidden />
      {label}
    </span>
  )
}

// A chip, the icon before the name, as a page's header shows its status
export function StatusChip( {label, icon, color, size = 'small'} )
{
  return <Chip size={size} variant='tonal' color={color} icon={<i className={icon} />} label={label} />
}
