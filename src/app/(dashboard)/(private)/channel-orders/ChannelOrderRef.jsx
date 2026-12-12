'use client'

import Link from 'next/link'

import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import ChannelIcon from '@/components/ChannelIcon'

import { channelLabel } from './channelOrderFormat'

// The icon's size beside each text size - about its line height
const ICON_SIZES = {h4: 32, h5: 26, h6: 24, body1: 20, body2: 18}

// A Channel Order wherever it's named: its channel's icon (the channel
// named in a tooltip, and to screen readers), then its order number - a
// link, given `href`. `variant` is the number's Typography variant, the
// icon sized to match unless `size` says. Where only text will do (a
// toast, a tooltip, sorting and search) it's channelOrderText().
export default function ChannelOrderRef( {order, href, variant = 'body1', size} )
{
  const number = `#${order.externalOrderId}`

  return (
    <span className='inline-flex items-center gap-2 align-middle'>
      <Tooltip title={channelLabel( order.channel )}>
        <span className='flex'><ChannelIcon channel={order.channel} size={size ?? ICON_SIZES[variant] ?? 20} named /></span>
      </Tooltip>

      {/* A span unless it's a heading - it's often inside a paragraph. A
          link takes the text's colour, as every link here does. */}
      <Typography variant={variant} component={variant.startsWith( 'h' ) ? undefined : 'span'} color={href ? undefined : 'text.primary'} className='whitespace-nowrap'>
        {href ? <Link href={href}>{number}</Link> : number}
      </Typography>
    </span>
  )
}
