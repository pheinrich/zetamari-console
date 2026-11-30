'use client'

import Link from 'next/link'

import Typography from '@mui/material/Typography'

import { channelLabel } from './channelOrderFormat'

// A Channel Order in a list: its channel, with its order number beneath
// (a link, given `href`). Sort and search these by channelOrderText().
export default function ChannelOrderRef( {order, href} )
{
  const link = href ? {component: Link, href} : {}

  return (
    <div className='flex flex-col'>
      <Typography className='font-medium' color='text.primary'>{channelLabel( order.channel )}</Typography>
      <Typography variant='body2' {...link}>#{order.externalOrderId}</Typography>
    </div>
  )
}
