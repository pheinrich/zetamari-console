/*
 * One-off, read-only: downloads every QuickBooks Online sales receipt,
 * invoice, estimate, customer and item into one JSON file, for the history
 * import (import-qbo-history.mjs) and the document links
 * (link-qbo-documents.mjs) to work from offline. Nothing in QuickBooks
 * changes.
 *
 * Uses the connection made with "Connect QuickBooks" (libs/quickbooks.js),
 * read from the database given: its ApiCredentials row 'qbo' (production)
 * or 'qbo-sandbox'. Intuit rotates refresh tokens, so a refresh saves the
 * new pair back to that row - otherwise the console's own connection
 * would stop working.
 *
 * The output holds customer data: write it outside the repository.
 *
 * Usage: node src/db/scripts/fetch-qbo-history.mjs <out.json> --db=dev|prod [--sandbox]
 */
import { writeFileSync } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const out = args.find( a => !a.startsWith( '--' ) )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const sandbox = args.includes( '--sandbox' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !out || !url )
{
  console.error( 'Usage: node src/db/scripts/fetch-qbo-history.mjs <out.json> --db=dev|prod [--sandbox]' )
  process.exit( 1 )
}

const provider = sandbox ? 'qbo-sandbox' : 'qbo'

const discoveryUrl = sandbox
  ? 'https://developer.api.intuit.com/.well-known/openid_sandbox_configuration'
  : 'https://developer.api.intuit.com/.well-known/openid_configuration'

const apiUrl = sandbox ? 'https://sandbox-quickbooks.api.intuit.com' : 'https://quickbooks.api.intuit.com'
const PAGE = 1000
const ENTITIES = ['Customer', 'Item', 'SalesReceipt', 'Invoice', 'Estimate']

// timezone 'Z': the console reads these DATETIMEs as UTC
const connection = await mysql.createConnection( {uri: url, timezone: 'Z'} )

try
{
  const [[credential]] = await connection.query( 'SELECT * FROM ApiCredentials WHERE provider = ?', [provider] )

  if( !credential?.refreshToken )
    throw new Error( `No '${provider}' connection in the ${db} database - connect QuickBooks first` )

  console.log( `Company: ${credential.accountName} (${provider}, ${db} database)` )

  const token = await accessToken( credential )
  const data = {fetchedAt: new Date().toISOString(), company: credential.accountName, realmId: credential.accountId}

  for( const entity of ENTITIES )
  {
    data[entity] = []

    for( let start = 1; ; start += PAGE )
    {
      const page = await query( credential.accountId, token, `SELECT * FROM ${entity} STARTPOSITION ${start} MAXRESULTS ${PAGE}` )

      data[entity].push( ...(page[entity] ?? []) )

      if( (page[entity]?.length ?? 0) < PAGE )
        break
    }

    console.log( `${entity}: ${data[entity].length}` )
  }

  // Inactive customers and items too: old sales name them
  for( const entity of ['Customer', 'Item'] )
  {
    const inactive = []

    for( let start = 1; ; start += PAGE )
    {
      const page = await query( credential.accountId, token, `SELECT * FROM ${entity} WHERE Active = false STARTPOSITION ${start} MAXRESULTS ${PAGE}` )

      inactive.push( ...(page[entity] ?? []) )

      if( (page[entity]?.length ?? 0) < PAGE )
        break
    }

    data[entity].push( ...inactive )
    console.log( `${entity} (inactive): ${inactive.length}` )
  }

  writeFileSync( out, JSON.stringify( data ) )
  console.log( `Wrote ${out}` )
}
finally
{
  await connection.end()
}

async function accessToken( credential )
{
  if( credential.accessToken && new Date( credential.accessTokenExpiresAt ) > new Date( Date.now() + 5 * 60_000 ) )
    return credential.accessToken

  const discovery = await (await fetch( discoveryUrl )).json()

  const response = await fetch( discovery.token_endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from( `${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}` ).toString( 'base64' )}`,
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams( {grant_type: 'refresh_token', refresh_token: credential.refreshToken} ),
  } )

  const tokens = await response.json().catch( () => ({}) )

  if( !response.ok )
    throw new Error( `Token refresh failed (${response.status}: ${tokens.error ?? ''}) [intuit_tid ${response.headers.get( 'intuit_tid' )}]` )

  // Save the rotated pair before anything else can fail
  await connection.query(
    'UPDATE ApiCredentials SET accessToken = ?, accessTokenExpiresAt = ?, refreshToken = ?, updatedAt = ? WHERE provider = ?',
    [tokens.access_token, new Date( Date.now() + tokens.expires_in * 1000 ), tokens.refresh_token, new Date(), provider],
  )

  return tokens.access_token
}

async function query( realmId, token, sql )
{
  const response = await fetch( `${apiUrl}/v3/company/${realmId}/query?query=${encodeURIComponent( sql )}&minorversion=75`, {
    headers: {Authorization: `Bearer ${token}`, Accept: 'application/json'},
  } )

  const body = await response.json().catch( () => ({}) )

  if( !response.ok || body.Fault )
    throw new Error( `Query failed (${response.status}): ${sql} - ${JSON.stringify( body.Fault ?? body )} [intuit_tid ${response.headers.get( 'intuit_tid' )}]` )

  return body.QueryResponse ?? {}
}
