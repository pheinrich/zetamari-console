import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { qboRedirectUri, startQboAuthorization } from '@/libs/quickbooks'

// "Connect QuickBooks": sends a logged-in console user to Intuit to
// approve access to the company's books (see libs/quickbooks.js). The
// OAuth state rides along in a short-lived, httpOnly cookie scoped to
// /api/qbo for the callback to check.
export const runtime = 'nodejs'

const COOKIE = 'qbo_oauth'

export async function GET( request )
{
  if( !await auth() )
    return NextResponse.redirect( new URL( '/login', request.url ) )

  let start

  try
  {
    start = await startQboAuthorization( qboRedirectUri( request.url ) )
  }
  catch( error )
  {
    return NextResponse.redirect( new URL( `/quickbooks?qbo=${encodeURIComponent( error.message )}`, request.url ) )
  }

  const response = NextResponse.redirect( start.url )

  response.cookies.set( COOKIE, start.state, {
    httpOnly: true,
    secure: request.nextUrl.protocol === 'https:',
    sameSite: 'lax',
    path: '/api/qbo',
    maxAge: 600,
  } )

  return response
}
