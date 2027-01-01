import { NextResponse } from 'next/server'

import { syncEtsyReviews } from '@/libs/channelOrders/etsyReviews'
import { cronRefusal } from '@/libs/cronAuth'

// The daily check for new Etsy reviews (libs/channelOrders/etsyReviews.js),
// run by Vercel's cron (vercel.json). Does nothing until Etsy is connected.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET( request )
{
  const refusal = cronRefusal( request )

  if( refusal )
    return refusal

  const result = await syncEtsyReviews()

  console.log( 'Etsy reviews check:', JSON.stringify( result ) )

  return NextResponse.json( result, {status: result.error ? 500 : 200} )
}
