import { randomBytes } from 'crypto'

import ApiCredential from '@/db/models/ApiCredential'

// QuickBooks Online's Accounting API, for reading and writing sales
// receipts and invoices. The app's credentials (QBO_CLIENT_ID,
// QBO_CLIENT_SECRET) come from the Intuit Developer portal; QBO_ENVIRONMENT
// picks 'sandbox' (the default, a test company) or 'production' (the real
// books). The company's owner approves access once through
// /api/qbo/connect (OAuth 2.0 authorization code); the tokens live in
// ApiCredentials under 'qbo', with the company's realm id as accountId.
// Access tokens last an hour; refresh tokens rotate, so every refresh
// saves the new pair.

const AUTHORIZE_URL = 'https://appcenter.intuit.com/connect/oauth2'
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer'
const SCOPES = 'com.intuit.quickbooks.accounting'
const MINOR_VERSION = 75
const PROVIDER = 'qbo'

// The two documents the console handles, by QBO entity name.
export const QBO_DOC_TYPES = ['SalesReceipt', 'Invoice']

export function qboEnvironment()
{
  return process.env.QBO_ENVIRONMENT === 'production' ? 'production' : 'sandbox'
}

function apiUrl()
{
  return qboEnvironment() === 'production' ? 'https://quickbooks.api.intuit.com' : 'https://sandbox-quickbooks.api.intuit.com'
}

// The redirect URI sent to Intuit: this server's own /api/qbo/callback.
export function qboRedirectUri( requestUrl )
{
  return new URL( '/api/qbo/callback', requestUrl ).toString()
}

export function qboConfigured()
{
  return !!(process.env.QBO_CLIENT_ID && process.env.QBO_CLIENT_SECRET)
}

function basicAuth()
{
  if( !qboConfigured() )
    throw new Error( 'QBO_CLIENT_ID and QBO_CLIENT_SECRET must both be set' )

  return `Basic ${Buffer.from( `${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}` ).toString( 'base64' )}`
}

// Start of the grant: a URL to send the company's owner to, plus the
// state to keep (in a short-lived cookie) for the callback.
export function startQboAuthorization( redirectUri )
{
  basicAuth()

  const state = randomBytes( 16 ).toString( 'base64url' )
  const url = new URL( AUTHORIZE_URL )

  url.search = new URLSearchParams( {
    client_id: process.env.QBO_CLIENT_ID,
    response_type: 'code',
    scope: SCOPES,
    redirect_uri: redirectUri,
    state,
  } )

  return {url: url.toString(), state}
}

// End of the grant: trades the callback's code for tokens, looks up the
// company's name, and stores the connection.
export async function completeQboAuthorization( {code, realmId, redirectUri} )
{
  if( !realmId )
    throw new Error( 'QuickBooks didn\'t say which company was connected' )

  const tokens = await tokenRequest( {grant_type: 'authorization_code', code, redirect_uri: redirectUri} )
  const info = await qboFetch( realmId, tokens.access_token, `/companyinfo/${realmId}` )
  const companyName = info.CompanyInfo?.CompanyName ?? null

  await ApiCredential.upsert( {
    provider: PROVIDER,
    ...tokenFields( tokens ),
    accountId: realmId,
    accountName: companyName,
    updatedAt: new Date(),
  } )

  return {companyName}
}

// {configured, connected, companyName, environment} for display - never the tokens.
export async function qboConnection()
{
  const credential = await ApiCredential.findByPk( PROVIDER )

  return {
    configured: qboConfigured(),
    connected: !!credential?.refreshToken,
    companyName: credential?.accountName ?? null,
    environment: qboEnvironment(),
  }
}

// Runs a QBO query (its SQL-like dialect) and returns the matching
// entities, e.g. qboQuery('SalesReceipt', "SELECT * FROM SalesReceipt WHERE ...").
export async function qboQuery( entity, query )
{
  const body = await qboRequest( `/query?query=${encodeURIComponent( query )}` )

  return body.QueryResponse?.[entity] ?? []
}

// One entity by id, e.g. qboRead('Invoice', '42').
export async function qboRead( entity, id )
{
  const body = await qboRequest( `/${entity.toLowerCase()}/${encodeURIComponent( id )}` )

  return body[entity]
}

// Creates an entity, or updates one when it carries Id and SyncToken
// (SyncToken is QBO's optimistic lock: a stale one is refused).
export async function qboSave( entity, data )
{
  const body = await qboRequest( `/${entity.toLowerCase()}`, {method: 'POST', body: JSON.stringify( data )} )

  return body[entity]
}

async function qboRequest( path, init = {} )
{
  const credential = await ApiCredential.findByPk( PROVIDER )

  if( !credential?.refreshToken )
    throw new Error( 'QuickBooks isn\'t connected - use "Connect QuickBooks" on the QuickBooks page' )

  return qboFetch( credential.accountId, await accessToken( credential ), path, init )
}

async function qboFetch( realmId, token, path, init = {} )
{
  const url = `${apiUrl()}/v3/company/${realmId}${path}${path.includes( '?' ) ? '&' : '?'}minorversion=${MINOR_VERSION}`

  const response = await fetch( url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(init.body ? {'Content-Type': 'application/json'} : {}),
    },
    cache: 'no-store',
  } )

  const body = await response.json().catch( () => ({}) )

  if( !response.ok || body.Fault )
  {
    const errors = body.Fault?.Error ?? []
    const detail = errors.map( e => e.Detail || e.Message ).filter( Boolean ).join( '; ' )

    throw new Error( `QuickBooks ${init.method ?? 'GET'} ${path.split( '?' )[0]} failed (${response.status})${detail ? `: ${detail}` : ''}` )
  }

  return body
}

async function accessToken( credential )
{
  if( credential.accessToken && credential.accessTokenExpiresAt > new Date( Date.now() + 60_000 ) )
    return credential.accessToken

  let tokens

  try
  {
    tokens = await tokenRequest( {grant_type: 'refresh_token', refresh_token: credential.refreshToken} )
  }
  catch( error )
  {
    throw new Error( `${error.message} - QuickBooks may need reconnecting` )
  }

  await credential.update( {...tokenFields( tokens ), updatedAt: new Date()} )

  return tokens.access_token
}

function tokenFields( tokens )
{
  return {
    accessToken: tokens.access_token,
    accessTokenExpiresAt: new Date( Date.now() + (tokens.expires_in ?? 3600) * 1000 ),
    refreshToken: tokens.refresh_token,
  }
}

async function tokenRequest( params )
{
  const response = await fetch( TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: basicAuth(),
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams( params ),
    cache: 'no-store',
  } )

  const body = await response.json().catch( () => ({}) )

  if( !response.ok )
    throw new Error( `QuickBooks token request failed (${response.status}${body.error ? `: ${body.error_description ?? body.error}` : ''})` )

  return body
}
