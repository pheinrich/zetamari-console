'use client'

import Tooltip from '@mui/material/Tooltip'

import { carrierOf } from '@/utils/shipments'

// Logos in /public
const LOGOS = {
  UPS: '/United_Parcel_Service_logo_2014.svg',
  USPS: '/USPS_-_Eagle_Icon.svg',
}

// The carrier of a channel's shipping method ("USPS Priority Mail"), with
// the whole method in a tooltip - a truck when there's no logo for it.
// Nothing when there's no method.
export default function CarrierIcon( {method} )
{
  if( !method )
    return null

  const logo = LOGOS[carrierOf( method )?.toUpperCase()]

  return (
    <Tooltip title={method}>
      {logo

        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={logo} alt={method} className='shrink-0' style={{blockSize: 18, inlineSize: 'auto'}} />
        : <i className='ri-truck-line text-lg text-textSecondary shrink-0' role='img' aria-label={method} />}
    </Tooltip>
  )
}
