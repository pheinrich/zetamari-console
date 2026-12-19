import { createHmac, timingSafeEqual } from 'node:crypto'

// The token in a password reset link: "<payload>.<signature>", the payload
// being the Person's id and when the link expires. Nothing is stored. The
// signature also covers the person's email and current (hashed) password,
// so changing either kills every link sent before - a link works once.
export const RESET_MINUTES = 60

function sign( payload, person )
{
  const secret = process.env.NEXTAUTH_SECRET

  if( !secret )
    throw new Error( 'NEXTAUTH_SECRET is not set' )

  return createHmac( 'sha256', secret )
    .update( JSON.stringify( ['password-reset', payload, person.email, person.password] ) )
    .digest( 'base64url' )
}

export function createResetToken( person, now = Date.now() )
{
  const payload = Buffer.from( JSON.stringify( {id: person.id, exp: now + RESET_MINUTES*60*1000} ) ).toString( 'base64url' )

  return `${payload}.${sign( payload, person )}`
}

// The Person id a token claims, to look them up by. Proves nothing until
// isResetTokenValid() has checked it against that person.
export function resetTokenPersonId( token )
{
  return readPayload( token )?.id ?? null
}

export function isResetTokenValid( token, person, now = Date.now() )
{
  const payload = readPayload( token )

  if( !payload || !person?.password || payload.id !== person.id || !( payload.exp > now ) )
    return false

  const [encoded, signature] = token.split( '.' )
  const given = Buffer.from( signature )
  const expected = Buffer.from( sign( encoded, person ) )

  return given.length === expected.length && timingSafeEqual( given, expected )
}

function readPayload( token )
{
  const parts = typeof token === 'string' ? token.split( '.' ) : []

  if( parts.length !== 2 )
    return null

  try
  {
    const payload = JSON.parse( Buffer.from( parts[0], 'base64url' ).toString() )

    return Number.isInteger( payload?.id ) && Number.isFinite( payload?.exp ) ? payload : null
  }
  catch
  {
    return null
  }
}
