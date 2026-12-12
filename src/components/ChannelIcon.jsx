'use client'

import Box from '@mui/material/Box'

import { channelLabel } from '@/app/(dashboard)/(private)/channel-orders/channelOrderFormat'

// Each channel's icon, after its site's favicon, in /public/images/channels
// - from the site's own larger icon where it has one, else drawn as SVG
// to match it. `invertInDark`: a dark mark on nothing, lost on a dark
// background without it.
const ICONS = {
  artfulhome: {src: '/images/channels/artfulhome.png'},
  etsy: {src: '/images/channels/etsy.svg'},
  faire: {src: '/images/channels/faire.png'},
  givingtree: {src: '/images/channels/givingtree.png'},
  houzz: {src: '/images/channels/houzz.svg'},
  indieme: {src: '/images/channels/indieme.svg'},
  plumbottom: {src: '/images/channels/plumbottom.svg', invertInDark: true},
  quickbooks: {src: '/images/channels/quickbooks.png'},
  squarespace: {src: '/images/channels/squarespace.png', invertInDark: true},
}

// A channel's icon, `size` px square - a generic one for a channel
// without its own. Decorative beside the channel's name; `named` when
// it stands in for the name, which it then carries for screen readers.
export default function ChannelIcon( {channel, size = 20, named = false} )
{
  const icon = ICONS[channel]
  const name = named ? channelLabel( channel ) : undefined

  if( !icon )
    return <i className='ri-store-2-line text-textSecondary shrink-0' style={{fontSize: size}} role={named ? 'img' : undefined} aria-label={name} aria-hidden={!named} />

  return (
    <Box
      component='img'
      src={icon.src}
      alt={name ?? ''}
      className='shrink-0 rounded-sm object-contain'
      sx={theme => ({
        blockSize: size,
        inlineSize: size,
        ...(icon.invertInDark && theme.applyStyles( 'dark', {filter: 'invert(1)'} )),
      })}
    />
  )
}

// A channel by name: its icon, then its name - inline, so it can sit in
// a line of text as well as in a picker
export function ChannelLabel( {channel, size} )
{
  return (
    <span className='inline-flex items-center gap-2 align-middle'>
      <ChannelIcon channel={channel} size={size} />
      {channelLabel( channel )}
    </span>
  )
}
