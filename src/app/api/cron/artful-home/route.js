import { NextResponse } from 'next/server'

import { syncArtfulHome } from '@/libs/channelOrders/artfulhomeSync'
import { cronRefusal } from '@/libs/cronAuth'

// The daily check of Artful Home's newest orders (libs/channelOrders/
// artfulhomeSync.js), run by Vercel's cron (vercel.json). Does nothing while
// the sync is off.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET( request )
{
  const refusal = cronRefusal( request )

  if( refusal )
    return refusal

  const result = await syncArtfulHome()

  console.log( 'Artful Home check:', JSON.stringify( result ) )

  return NextResponse.json( result, {status: result.error ? 500 : 200} )
}
