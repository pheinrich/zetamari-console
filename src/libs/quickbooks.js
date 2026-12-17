import { randomBytes } from 'crypto'

import ApiCredential from '@/db/models/ApiCredential'

// QuickBooks Online's Accounting API, for reading and writing sales
// receipts and invoices. The app's credentials (QBO_CLIENT_ID,
// QBO_CLIENT_SECRET) come from the Intuit Developer portal; QBO_ENVIRONMENT
// picks 'sandbox' (the default, a test company) or 'production' (the real
// books). The company's owner approves access once through
// /api/qbo/connect (OAuth 2.0 authorization code); the tokens live in
// ApiCredentials under 'qbo' (production) or 'qbo-sandbox', with the
// company's realm id as accountId.
// Access tokens last an hour; refresh tokens rotate, so every refresh
// saves the new pair.

// Intuit's OAuth endpoints come from its discovery document (one per
// environment), as Intuit asks, rather than being written in here. It's
// fetched once per server process and kept for a day.
const DISCOVERY_URLS = {
  sandbox: 'https://developer.api.intuit.com/.well-known/openid_sandbox_configuration',
  production: 'https://developer.api.intuit.com/.well-known/openid_configuration',
}

const DISCOVERY_TTL = 24 * 60 * 60 * 1000
const SCOPES = 'com.intuit.quickbooks.accounting'
const MINOR_VERSION = 75

export function qboEnvironment()
{
  return process.env.QBO_ENVIRONMENT === 'production' ? 'production' : 'sandbox'
}

// Each environment keeps its own connection, so switching QBO_ENVIRONMENT
// never sends one company's tokens to the other's API.
function provider()
{
  return qboEnvironment() === 'production' ? 'qbo' : 'qbo-sandbox'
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

let discovery = null

async function oauthEndpoints()
{
  const environment = qboEnvironment()

  if( discovery?.environment === environment && discovery.fetchedAt > Date.now() - DISCOVERY_TTL )
    return discovery

  const response = await fetch( DISCOVERY_URLS[environment], {cache: 'no-store'} )
  const body = await response.json().catch( () => ({}) )

  if( !response.ok || !body.authorization_endpoint || !body.token_endpoint )
    throw new Error( `Couldn't read Intuit's discovery document (${response.status})` )

  discovery = {environment, fetchedAt: Date.now(), authorize: body.authorization_endpoint, token: body.token_endpoint}

  return discovery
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
export async function startQboAuthorization( redirectUri )
{
  basicAuth()

  const state = randomBytes( 16 ).toString( 'base64url' )
  const url = new URL( (await oauthEndpoints()).authorize )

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
    provider: provider(),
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
  const credential = await ApiCredential.findByPk( provider() )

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

// Every match, a page (QBO's 1,000 limit) at a time - `query` without
// STARTPOSITION/MAXRESULTS.
export async function qboQueryAll( entity, query )
{
  const all = []

  for( let start = 1; ; start += 1000 )
  {
    const page = await qboQuery( entity, `${query} STARTPOSITION ${start} MAXRESULTS 1000` )

    all.push( ...page )

    if( page.length < 1000 )
      return all
  }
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
  const credential = await ApiCredential.findByPk( provider() )

  if( !credential?.refreshToken )
    throw new Error( 'QuickBooks isn\'t connected - use "Connect QuickBooks" in Settings' )

  try
  {
    return await qboFetch( credential.accountId, await accessToken( credential ), path, init )
  }
  catch( error )
  {
    // Refused although it looked unexpired (revoked, or a stored expiry
    // that was wrong): refresh once and retry
    if( error.status !== 401 )
      throw error

    return qboFetch( credential.accountId, await accessToken( credential, {force: true} ), path, init )
  }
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

    throw qboError( `QuickBooks ${init.method ?? 'GET'} ${path.split( '?' )[0]} failed (${response.status})${detail ? `: ${detail}` : ''}`, response )
  }

  return body
}

async function accessToken( credential, {force = false} = {} )
{
  if( !force && credential.accessToken && credential.accessTokenExpiresAt > new Date( Date.now() + 60_000 ) )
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
  const response = await fetch( (await oauthEndpoints()).token, {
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
    throw qboError( `QuickBooks token request failed (${response.status}${body.error ? `: ${body.error_description ?? body.error}` : ''})`, response )

  return body
}

// An error for a failed Intuit request, carrying the response's intuit_tid
// (Intuit's id for the request, which its support asks for) in the message
// and as error.intuitTid, and logged on the server.
function qboError( message, response )
{
  const tid = response.headers.get( 'intuit_tid' )
  const error = new Error( tid ? `${message} [intuit_tid ${tid}]` : message )

  error.intuitTid = tid
  error.status = response.status
  console.error( error.message )

  return error
}
