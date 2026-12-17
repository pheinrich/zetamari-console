/*
 * One-off: replaces the QuickBooks copies of Etsy sales with Etsy's own
 * record. Sales paid with Etsy Payments were copied into QuickBooks by
 * hand, each with the Etsy order number in its note; import-qbo-history.mjs
 * made them QuickBooks Channel Orders and their Orders. Here each Etsy
 * order named in such a note is fetched from Etsy's API (the console's
 * own connection - see libs/channelOrders/etsyApi.js) and becomes an
 * accepted Etsy Channel Order, linked to the existing Order(s) in place
 * of the QuickBooks one, which is unlinked and dismissed with a note
 * naming what it duplicates (as dedupe-qbo-links.mjs does). The Orders
 * themselves - Pieces, phase history, Shipments - are untouched.
 *
 * A sale is taken as the Etsy order its note names when the two agree:
 * the sale's total is Etsy's less tax (QuickBooks left out the tax Etsy
 * collected), to within TOLERANCE, and their dates are within a few days.
 * Some notes repeat a neighbouring sale's order number instead; for
 * those the one Etsy order no other sale claims with that total, within
 * 3 days, is taken - and reported as a correction. Anything else is
 * reported, not guessed at, as are Etsy orders the console has no record
 * of at all.
 *
 * Some Etsy sales were entered with another payment type (or none): one
 * whose note names an Etsy order that agrees with it is taken the same
 * way, and <pairs.csv> (columns QuickBooks and Etsy: a QuickBooks sale's
 * number and the Etsy order it is) names the rest - a paired sale need
 * only match the Etsy order's total less tax, whatever its date.
 *
 * The buyer gets Etsy as a CustomerSource if they lack it. Etsy's buyer
 * ID isn't recorded: the order email names the buyer by username, which
 * the API doesn't give, and accept.js matches buyers on that.
 *
 * Etsy's tokens are always taken from the prod database's ApiCredentials
 * (a refresh token rotates on use, so one connection serves both): a
 * refreshed pair is saved back there even on a dry run.
 *
 * Usage: node src/db/scripts/import-etsy-history.mjs --db=dev|prod [--pairs=<pairs.csv>] [--apply]
 * Without --apply everything is done and then rolled back: a dry run.
 */
import { readFileSync } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const apply = args.includes( '--apply' )
const pairsPath = args.find( a => a.startsWith( '--pairs=' ) )?.slice( 8 )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !url || !process.env.ETSY_API_KEY || !process.env.ETSY_SHARED_SECRET )
{
  console.error( 'Usage: node src/db/scripts/import-etsy-history.mjs --db=dev|prod [--pairs=<pairs.csv>] [--apply]  (needs ETSY_API_KEY, ETSY_SHARED_SECRET)' )
  process.exit( 1 )
}

// QuickBooks sale number -> Etsy order number, from <pairs.csv>
const pairs = new Map()

if( pairsPath )
{
  const [head, ...rows] = readFileSync( pairsPath, 'utf8' ).replace( /^\ufeff/, '' ).trim().split( /\r?\n/ ).map( l => l.split( ',' ).map( c => c.trim() ) )
  const [qboCol, etsyCol] = [head.indexOf( 'QuickBooks' ), head.indexOf( 'Etsy' )]

  if( qboCol < 0 || etsyCol < 0 )
    throw new Error( `${pairsPath} needs QuickBooks and Etsy columns` )

  for( const row of rows )
    pairs.set( row[qboCol], row[etsyCol] )
}

const API_URL = 'https://api.etsy.com/v3'
const API_KEY = `${process.env.ETSY_API_KEY}:${process.env.ETSY_SHARED_SECRET}`
const SINCE = '2020-11-20'   // a little before the QuickBooks import's first sale
const TOLERANCE = 0.5         // dollars between a sale's total and Etsy's less tax

const money = m => (m ? m.amount / m.divisor : 0)
const round = n => Math.round( n * 100 ) / 100
const pacificDate = seconds => new Intl.DateTimeFormat( 'en-CA', {timeZone: 'America/Los_Angeles'} ).format( new Date( seconds * 1000 ) )
const COUNTRIES = {US: 'United States', CA: 'Canada', GB: 'United Kingdom', AU: 'Australia'}

// --- Etsy

async function etsyToken()
{
  const prod = await mysql.createConnection( {uri: process.env.PROD_DATABASE_URL, dateStrings: true, timezone: 'Z'} )

  try
  {
    const [[credential]] = await prod.query( "SELECT accountId, accessToken, accessTokenExpiresAt, refreshToken FROM ApiCredentials WHERE provider = 'etsy'" )

    if( !credential?.refreshToken )
      throw new Error( 'Etsy isn\'t connected - use "Connect Etsy" on the Channel Orders page' )

    if( credential.accessToken && new Date( `${credential.accessTokenExpiresAt}Z` ) > new Date( Date.now() + 5 * 60_000 ) )
      return {shopId: credential.accountId, token: credential.accessToken}

    const response = await fetch( `${API_URL}/public/oauth/token`, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded', 'x-api-key': API_KEY},
      body: new URLSearchParams( {grant_type: 'refresh_token', client_id: process.env.ETSY_API_KEY, refresh_token: credential.refreshToken} ),
    } )

    const tokens = await response.json().catch( () => ({}) )

    if( !response.ok )
      throw new Error( `Etsy token refresh failed (${response.status}) - Etsy may need reconnecting` )

    await prod.query(
      "UPDATE ApiCredentials SET accessToken = ?, accessTokenExpiresAt = ?, refreshToken = ?, updatedAt = NOW() WHERE provider = 'etsy'",
      [tokens.access_token, new Date( Date.now() + (tokens.expires_in ?? 3600) * 1000 ), tokens.refresh_token],
    )

    return {shopId: credential.accountId, token: tokens.access_token}
  }
  finally
  {
    await prod.end()
  }
}

async function etsyReceipts()
{
  const {shopId, token} = await etsyToken()
  const receipts = []

  for( let offset = 0; ; offset += 100 )
  {
    const params = new URLSearchParams( {limit: 100, offset, sort_on: 'created', sort_order: 'asc', min_created: Math.floor( new Date( SINCE ) / 1000 )} )
    const response = await fetch( `${API_URL}/application/shops/${shopId}/receipts?${params}`, {headers: {'x-api-key': API_KEY, Authorization: `Bearer ${token}`}} )
    const page = await response.json().catch( () => ({}) )

    if( !response.ok )
      throw new Error( `Etsy receipts request failed (${response.status})` )

    receipts.push( ...page.results )

    if( page.results.length < 100 || receipts.length >= page.count )
      return receipts
  }
}

// --- The import

const receipts = await etsyReceipts()
const receiptById = new Map( receipts.map( r => [String( r.receipt_id ), r] ) )

const connection = await mysql.createConnection( {uri: url, dateStrings: true} )
const q = async ( sql, params ) => (await connection.query( sql, params ))[0]

await connection.beginTransaction()

const stats = {imported: 0, linkedOrders: 0, dismissed: 0, sources: 0, lines: 0, matchedLines: 0}
const report = {corrected: [], near: [], mismatched: [], several: [], alreadyEtsy: [], notInConsole: []}

try
{
  const sales = await q( `
    SELECT o.id, o.externalOrderId, o.orderedOn, o.total, o.notes, o.customerId, o.paymentType,
      (SELECT GROUP_CONCAT( l.orderId ) FROM ChannelOrderOrders l WHERE l.channelOrderId = o.id) AS orderIds
    FROM ChannelOrders o
    WHERE o.channel = 'quickbooks' AND o.status = 'accepted'
      AND (o.paymentType = 'Etsy Payments' OR o.notes REGEXP '[0-9]{9,10}' OR o.externalOrderId IN (?))`, [[...pairs.keys(), '']] )

  const existingEtsy = new Set( (await q( "SELECT externalOrderId FROM ChannelOrders WHERE channel = 'etsy'" )).map( r => r.externalOrderId ) )

  const lessTax = r => round( money( r.grandtotal ) - money( r.total_tax_cost ) - money( r.total_vat_cost ) )
  const days = ( r, sale ) => Math.abs( new Date( pacificDate( r.created_timestamp ) ) - new Date( sale.orderedOn ) ) / 864e5
  const fits = ( r, sale, within ) => r && Math.abs( lessTax( r ) - Number( sale.total ) ) < TOLERANCE && days( r, sale ) <= within
  const label = sale => `QuickBooks ${sale.externalOrderId} (${sale.orderedOn}, $${sale.total})`
  const noted = sale => [...new Set( [...sale.notes.matchAll( /\b\d{9,10}\b/g )].map( m => m[0] ) )]

  // Each sale's Etsy order: the one its note names, where they agree ...
  const etsyIdOf = new Map()
  const unresolved = []

  for( const sale of sales )
  {
    const ids = noted( sale )
    const paired = pairs.get( sale.externalOrderId )
    const etsyPaid = sale.paymentType === 'Etsy Payments'

    if( paired )
    {
      const r = receiptById.get( paired )

      if( r && Math.abs( lessTax( r ) - Number( sale.total ) ) < TOLERANCE )
        etsyIdOf.set( sale, paired )
      else
        report.mismatched.push( `${label( sale )}: paired with Etsy ${paired}${r ? `, $${lessTax( r )} before tax` : ', which Etsy doesn\'t have'}` )
    }
    else if( !etsyPaid )
    {
      // Paid otherwise: only when its note names an Etsy order that agrees
      if( ids.length === 1 && fits( receiptById.get( ids[0] ), sale, 5 ) )
        etsyIdOf.set( sale, ids[0] )
    }
    else if( ids.length !== 1 )
      report.several.push( `${label( sale )}: names ${ids.join( ', ' ) || 'no Etsy order'}` )
    else if( fits( receiptById.get( ids[0] ), sale, 5 ) )
      etsyIdOf.set( sale, ids[0] )
    else
      unresolved.push( sale )
  }

  // ... else the one unclaimed Etsy order that fits it
  const claimed = new Set( [...etsyIdOf.values(), ...existingEtsy] )

  for( const sale of unresolved )
  {
    const [named] = noted( sale )
    const candidates = receipts.filter( r => !claimed.has( String( r.receipt_id ) ) && fits( r, sale, 3 ) )

    if( candidates.length === 1 )
    {
      const id = String( candidates[0].receipt_id )

      etsyIdOf.set( sale, id )
      claimed.add( id )
      report.corrected.push( `${label( sale )}: its note names Etsy ${named}, but it is Etsy ${id} (${pacificDate( candidates[0].created_timestamp )}, $${lessTax( candidates[0] )} before tax)` )
    }
    else
    {
      const r = receiptById.get( named )

      report.mismatched.push( `${label( sale )}: its note names Etsy ${named}${r ? ` (${pacificDate( r.created_timestamp )}, $${lessTax( r )} before tax)` : ', which Etsy doesn\'t have'}; ${candidates.length ? `${candidates.length} other Etsy orders fit` : 'no other Etsy order fits'}` )
    }
  }

  for( const [sale, id] of etsyIdOf )
    if( Math.abs( lessTax( receiptById.get( id ) ) - Number( sale.total ) ) >= 0.02 )
      report.near.push( `${label( sale )} -> Etsy ${id} ($${lessTax( receiptById.get( id ) )} before tax)` )

  const salesByEtsyId = new Map()

  for( const [sale, id] of etsyIdOf )
    salesByEtsyId.set( id, [...(salesByEtsyId.get( id ) ?? []), sale] )

  const [products, aliases] = [await q( 'SELECT id, sku FROM Products WHERE sku IS NOT NULL' ), await q( 'SELECT productId, sku FROM ProductAliases' )]

  const productBySku = new Map( [
    ...aliases.map( a => [a.sku.trim().toLowerCase(), a.productId] ),
    ...products.map( p => [p.sku.trim().toLowerCase(), p.id] ),
  ] )

  for( const [etsyId, group] of salesByEtsyId )
  {
    const qbo = group.map( label ).join( ' + ' )
    const receipt = receiptById.get( etsyId )

    if( existingEtsy.has( etsyId ) )
    {
      report.alreadyEtsy.push( `Etsy ${etsyId}: ${qbo} - already an Etsy Channel Order` )
      continue
    }

    const tax = money( receipt.total_tax_cost ) + money( receipt.total_vat_cost )

    const orderIds = [...new Set( group.flatMap( s => (s.orderIds ?? '').split( ',' ).filter( Boolean ).map( Number ) ) )]
    const customerIds = [...new Set( group.map( s => s.customerId ).filter( Boolean ) )]
    const orderedOn = pacificDate( receipt.created_timestamp )

    const shipTo = {
      name: receipt.name || null,
      company: null,
      street1: receipt.first_line || null,
      street2: receipt.second_line || null,
      city: receipt.city || null,
      state: receipt.state || null,
      postalCode: receipt.zip || null,
      country: COUNTRIES[receipt.country_iso] ?? receipt.country_iso ?? null,
      phone: null,
      email: null,
    }

    const lines = (receipt.transactions ?? []).map( t => ({
      sku: t.sku || null,
      description: [t.title, ...(t.variations ?? []).map( v => `${v.formatted_name}: ${v.formatted_value}` )].filter( Boolean ).join( ', ' ) || null,
      unitPrice: t.price ? money( t.price ) : null,
      quantity: t.quantity,
    }) )

    const [inserted] = await connection.query( 'INSERT INTO ChannelOrders SET ?', [{
      channel: 'etsy',
      externalOrderId: etsyId,
      status: 'accepted',
      orderedOn,
      paymentType: null,
      buyerName: receipt.name || null,
      buyerEmail: receipt.buyer_email || null,
      shipTo: JSON.stringify( shipTo ),
      linesComplete: 1,
      expectedLineCount: lines.length,
      subtotal: round( money( receipt.total_price ) ),
      shipping: money( receipt.total_shipping_cost ) ? round( money( receipt.total_shipping_cost ) ) : null,
      discount: money( receipt.discount_amt ) ? round( money( receipt.discount_amt ) ) : null,
      tax: tax ? round( tax ) : null,
      total: round( money( receipt.grandtotal ) ),
      notes: [
        receipt.message_from_buyer?.trim() || null,
        `From Etsy's records, in place of ${qbo}, which ${group.length > 1 ? 'were' : 'was'} copied into QuickBooks by hand`,
      ].filter( Boolean ).join( '\n' ),
      customerId: customerIds.length === 1 ? customerIds[0] : null,
      createdAt: new Date( receipt.created_timestamp * 1000 ),
    }] )

    const channelOrderId = inserted.insertId

    for( const [i, line] of lines.entries() )
    {
      const productId = line.sku ? productBySku.get( line.sku.trim().toLowerCase() ) ?? null : null

      await q( 'INSERT INTO ChannelOrderLines SET ?', [{channelOrderId, position: i + 1, ...line, productId}] )
      stats.lines++

      if( productId )
        stats.matchedLines++
    }

    for( const orderId of orderIds )
      await q( 'INSERT INTO ChannelOrderOrders (channelOrderId, orderId) VALUES (?, ?)', [channelOrderId, orderId] )

    for( const sale of group )
    {
      const linked = (sale.orderIds ?? '').split( ',' ).filter( Boolean )

      await q( 'DELETE FROM ChannelOrderOrders WHERE channelOrderId = ?', [sale.id] )
      await q(
        "UPDATE ChannelOrders SET status = 'dismissed', notes = CONCAT_WS( '\\n', notes, ? ) WHERE id = ?",
        [`Duplicate of Etsy ${etsyId}${linked.length ? ` (order #${linked.join( ', #' )})` : ''}, which was copied into QuickBooks by hand - not linked`, sale.id],
      )
      stats.dismissed++
    }

    for( const customerId of customerIds )
    {
      const [has] = await q( "SELECT 1 FROM CustomerSources WHERE customerId = ? AND sourceName = 'Etsy'", [customerId] )

      if( !has )
      {
        await q( "INSERT INTO CustomerSources (customerId, sourceType, sourceName, firstSeenOn) VALUES (?, 'website', 'Etsy', ?)", [customerId, orderedOn] )
        stats.sources++
      }
    }

    stats.imported++
    stats.linkedOrders += orderIds.length
  }

  // Etsy orders the console has no record of: no QuickBooks sale is (or
  // was already found to be) a copy of it, and it isn't an Etsy Channel Order
  const dismissedNamed = new Set( (await q( "SELECT notes FROM ChannelOrders WHERE channel = 'quickbooks' AND paymentType = 'Etsy Payments' AND status = 'dismissed'" ))
    .flatMap( noted ) )

  for( const r of receipts )
  {
    const id = String( r.receipt_id )

    if( !salesByEtsyId.has( id ) && !dismissedNamed.has( id ) && !existingEtsy.has( id ) )
      report.notInConsole.push( `Etsy ${id} (${pacificDate( r.created_timestamp )}, $${money( r.grandtotal )}${r.refunds?.length ? ', refunded' : ''}${r.status ? `, ${r.status}` : ''})` )
  }

  console.log( `Etsy orders since ${SINCE}: ${receipts.length}; QuickBooks sales considered (paid with Etsy Payments, naming an Etsy order, or paired): ${sales.length}` )
  console.log( `Imported ${stats.imported} Etsy Channel Orders (${stats.lines} lines, ${stats.matchedLines} matched to products by SKU), linked to ${stats.linkedOrders} Orders; dismissed ${stats.dismissed} QuickBooks copies; Etsy added as a source for ${stats.sources} customers` )

  for( const [key, title] of [
    ['corrected', 'Imported as a different Etsy order than its QuickBooks note names'],
    ['near', 'Imported, though the totals differ by a few cents'],
    ['mismatched', 'Not imported - no Etsy order fits'],
    ['several', 'Not imported - QuickBooks note names other than one Etsy order'],
    ['alreadyEtsy', 'Not imported - already an Etsy Channel Order'],
    ['notInConsole', 'Etsy orders with no record in the console (not imported)'],
  ] )
    if( report[key].length )
      console.log( `\n${title} (${report[key].length}):\n  ${report[key].join( '\n  ' )}` )

  if( apply )
  {
    await connection.commit()
    console.log( `\nApplied to ${db}.` )
  }
  else
  {
    await connection.rollback()
    console.log( '\nDry run - rolled back. Add --apply to keep it.' )
  }
}
catch( error )
{
  await connection.rollback()
  console.error( error.message )
  process.exitCode = 1
}
finally
{
  await connection.end()
}
