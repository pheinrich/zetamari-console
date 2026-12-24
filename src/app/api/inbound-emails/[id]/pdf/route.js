import { NextResponse } from 'next/server'

import InboundEmail from '@/db/models/InboundEmail'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { isPdf } from '@/libs/channelOrders/pdf'

// An order PDF taken from a forward (see libs/channelOrders/ingest.js's
// ingestPdf()), for the Inbound page's viewer to show - to a logged-in
// console user only. 404 for an InboundEmail that's an email.
export const runtime = 'nodejs'

export async function GET( request, {params} )
{
  if( !await auth() )
    return NextResponse.json( {error: 'Unauthorized'}, {status: 401} )

  await sequelize.sync()

  const {id} = await params
  const inbound = await InboundEmail.findByPk( Number( id ), {attributes: ['id', 'subject', 'raw']} )

  if( !inbound || !isPdf( inbound.raw ) )
    return NextResponse.json( {error: 'No such PDF'}, {status: 404} )

  const filename = (inbound.subject || 'order.pdf').replace( /[^\w .()-]/g, '_' )

  return new NextResponse( inbound.raw, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  } )
}
