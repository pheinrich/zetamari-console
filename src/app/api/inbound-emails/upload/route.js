import { NextResponse } from 'next/server'

import { auth } from '@/libs/auth'
import { ingestUploadedPdf } from '@/libs/channelOrders/ingest'

// An order PDF dropped on the Inbound page (channel-emails/PdfDropZone):
// one file per request, as multipart form data (`file`), stored and
// parsed as if it had been forwarded - see ingest.js's
// ingestUploadedPdf(). A route rather than a server action because
// those take at most 1 MB, and a Faire packing slip is a few.
export const runtime = 'nodejs'

// Vercel refuses request bodies over 4.5 MB before they get here
const MAX_BYTES = 4.5 * 1024 * 1024

export async function POST( request )
{
  const session = await auth()

  if( !session )
    return NextResponse.json( {error: 'Unauthorized'}, {status: 401} )

  const form = await request.formData().catch( () => null )
  const file = form?.get( 'file' )

  if( !file || typeof file === 'string' )
    return NextResponse.json( {error: 'No file uploaded'}, {status: 400} )

  if( file.size > MAX_BYTES )
    return NextResponse.json( {error: `${file.name} is too large (at most 4.5 MB)`}, {status: 413} )

  try
  {
    const result = await ingestUploadedPdf( {
      filename: file.name || null,
      content: Buffer.from( await file.arrayBuffer() ),
      fromAddress: session.user?.email ?? null,
    } )

    return NextResponse.json( result )
  }
  catch( error )
  {
    return NextResponse.json( {status: 'failed', error: error.message}, {status: 500} )
  }
}
