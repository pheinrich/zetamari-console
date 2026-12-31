import { createHash, timingSafeEqual } from 'crypto'

import { NextResponse } from 'next/server'

// Vercel's cron (vercel.json) sends CRON_SECRET as a Bearer token when that
// variable is set. -> the response refusing any other request, or null.
// Without the variable it refuses everything rather than running open.
export function cronRefusal( request )
{
  const secret = process.env.CRON_SECRET

  if( !secret )
    return NextResponse.json( {error: 'CRON_SECRET is not configured'}, {status: 503} )

  if( !same( request.headers.get( 'authorization' ) ?? '', `Bearer ${secret}` ) )
    return NextResponse.json( {error: 'Unauthorized'}, {status: 401} )

  return null
}

// Constant-time; hashing first gives both sides the same length
function same( a, b )
{
  const digest = s => createHash( 'sha256' ).update( s ).digest()

  return timingSafeEqual( digest( a ), digest( b ) )
}
