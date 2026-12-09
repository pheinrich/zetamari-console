import { NextResponse } from 'next/server'

import { auth } from '@/lib/auth'
import { completeQboAuthorization, qboRedirectUri } from '@/libs/quickbooks'

// Intuit's redirect back after the company's owner approves (or declines)
// access - the app's registered redirect URI. Checks the state against the
// cookie /api/qbo/connect set, then stores the connection. Either way it
// returns to the QuickBooks page with ?qbo=connected or ?qbo=<what failed>.
export const runtime = 'nodejs'

const COOKIE = 'qbo_oauth'

export async function GET( request )
{
  if( !await auth() )
    return NextResponse.redirect( new URL( '/login', request.url ) )

  const params = request.nextUrl.searchParams
  const state = request.cookies.get( COOKIE )?.value
  let outcome

  if( params.get( 'error' ) )
    outcome = params.get( 'error_description' ) || params.get( 'error' )
  else if( !state || params.get( 'state' ) !== state )
    outcome = 'The QuickBooks sign-in expired or didn\'t match - please try again'
  else
  {
    try
    {
      await completeQboAuthorization( {
        code: params.get( 'code' ),
        realmId: params.get( 'realmId' ),
        redirectUri: qboRedirectUri( request.url ),
      } )
      outcome = 'connected'
    }
    catch( error )
    {
      outcome = error.message
    }
  }

  const response = NextResponse.redirect( new URL( `/quickbooks?qbo=${encodeURIComponent( outcome )}`, request.url ) )

  response.cookies.delete( {name: COOKIE, path: '/api/qbo'} )

  return response
}
