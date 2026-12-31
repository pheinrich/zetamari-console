import { NextResponse } from 'next/server'

import { linkClassInvoices } from '@/libs/classInvoices'
import { cronRefusal } from '@/libs/cronAuth'
import { linkInvoicesOfEstimates } from '@/libs/quickbooksDocs'

// The daily check for invoices made in QuickBooks from the console's
// estimates (libs/quickbooksDocs.js), and for class seats entered by hand
// (libs/classInvoices.js), run by Vercel's cron (vercel.json).
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET( request )
{
  const refusal = cronRefusal( request )

  if( refusal )
    return refusal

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
