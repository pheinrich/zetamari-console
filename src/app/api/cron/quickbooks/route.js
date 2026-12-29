import { createHash, timingSafeEqual } from 'crypto'

import { NextResponse } from 'next/server'

import { linkClassInvoices } from '@/libs/classInvoices'
import { linkInvoicesOfEstimates } from '@/libs/quickbooksDocs'

// The daily check for invoices made in QuickBooks from the console's
// estimates (libs/quickbooksDocs.js), and for class seats entered by hand
// (libs/classInvoices.js), run by Vercel's cron (vercel.json).
// Vercel sends CRON_SECRET as a Bearer token when that variable is set;
// without it this refuses everything rather than running open.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET( request )
{
  const secret = process.env.CRON_SECRET

  if( !secret )
    return NextResponse.json( {error: 'CRON_SECRET is not configured'}, {status: 503} )

  if( !same( request.headers.get( 'authorization' ) ?? '', `Bearer ${secret}` ) )
    return NextResponse.json( {error: 'Unauthorized'}, {status: 401} )

  try
  {
    const {checked, found} = await linkInvoicesOfEstimates()
    const seats = await linkClassInvoices()

    console.log( `QuickBooks check: ${checked} estimates, ${found.length} invoices found; ${seats.checked} class seats, ${seats.found.length} found` )

    return NextResponse.json( {checked, found: found.length, seatsChecked: seats.checked, seatsFound: seats.found.length} )
  }
  catch( error )
  {
    console.error( 'QuickBooks check failed:', error.message )

    return NextResponse.json( {error: 'The QuickBooks check failed'}, {status: 500} )
  }
}

// Constant-time; hashing first gives both sides the same length
function same( a, b )
{
  const digest = s => createHash( 'sha256' ).update( s ).digest()

  return timingSafeEqual( digest( a ), digest( b ) )
}
