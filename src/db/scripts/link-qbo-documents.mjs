/*
 * One-off: links past sales to their QuickBooks documents (QuickBooksDocs),
 * from fetch-qbo-history.mjs's download. Nothing in QuickBooks changes.
 *
 *  1. The history import's own record: every QuickBooks Channel Order's
 *     notes name the receipt or invoice it copies, and a dismissed copy's
 *     also name the Order(s) whose channel sale it duplicates. Those were
 *     paired by customer and products, so where the document's P.O. Number
 *     names another sale, that one is taken instead, and reported.
 *  2. For sales still without a document, the channel's order number in
 *     the document itself: an estimate's or invoice's P.O. Number, or a
 *     sales receipt's reference number, which is Squarespace's order
 *     number (the totals must agree).
 *  3. An invoice's estimate, and an estimate's invoices, as QuickBooks
 *     links them.
 *
 * Anything that names no sale, or more than one, is reported and left.
 * Rerunning adds only what's missing.
 *
 * Usage: node src/db/scripts/link-qbo-documents.mjs <qbo.json> --db=dev|prod [--apply]
 * Without --apply it's a dry run, rolled back - before the migration has
 * run, against a temporary table holding what the migration would copy.
 */
import { readFileSync } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const file = args.find( a => !a.startsWith( '--' ) )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !file || !url )
{
  console.error( 'Usage: node src/db/scripts/link-qbo-documents.mjs <qbo.json> --db=dev|prod [--apply]' )
  process.exit( 1 )
}

const NOTE = /^QuickBooks (invoice|sales receipt) \S+ \(id (\d+)\)/
const TYPES = {invoice: 'Invoice', 'sales receipt': 'SalesReceipt'}
const TOLERANCE = 0.5   // dollars

const qbo = JSON.parse( readFileSync( file, 'utf8' ) )
const docs = new Map( ['Invoice', 'SalesReceipt', 'Estimate'].flatMap( type => qbo[type].map( d => [`${type} ${d.Id}`, d] ) ) )
const linked = ( doc, type ) => (doc.LinkedTxn ?? []).filter( t => t.TxnType === type ).map( t => t.TxnId )
const poNumber = doc => (doc.CustomField ?? []).find( f => f.Name === 'P.O. Number' )?.StringValue ?? ''

const connection = await mysql.createConnection( {uri: url, dateStrings: true, timezone: 'Z'} )
const q = async ( sql, params ) => (await connection.query( sql, params ))[0]

if( !(await q( "SHOW TABLES LIKE 'QuickBooksDocs'" )).length )
{
  if( apply )
  {
    console.error( `The ${db} database has no QuickBooksDocs table - run the migrations first` )
    await connection.end()
    process.exit( 1 )
  }

  // Gone when the connection closes
  await q( `
    CREATE TEMPORARY TABLE QuickBooksDocs
    SELECT id AS channelOrderId, qboDocType AS type, qboDocId AS qboId, qboDocNumber AS docNumber
    FROM ChannelOrders WHERE qboDocId IS NOT NULL AND qboDocType IS NOT NULL` )
  console.log( 'No QuickBooksDocs table yet: using a temporary one' )
}

await connection.beginTransaction()

try
{
  const sales = await q( 'SELECT id, channel, externalOrderId, status, orderedOn, total, notes FROM ChannelOrders' )
  const links = await q( 'SELECT channelOrderId, orderId FROM ChannelOrderOrders' )
  const saleById = new Map( sales.map( s => [s.id, s] ) )
  const salesOfOrder = Map.groupBy( links, l => l.orderId )
  const has = new Map()   // sale id -> Set of 'type id'
  const rows = []
  const counts = {}
  const report = []

  for( const r of await q( 'SELECT channelOrderId, type, qboId FROM QuickBooksDocs' ) )
    has.set( r.channelOrderId, (has.get( r.channelOrderId ) ?? new Set()).add( `${r.type} ${r.qboId}` ) )

  function link( saleId, type, id, how )
  {
    const key = `${type} ${id}`
    const mine = has.get( saleId ) ?? new Set()

    if( mine.has( key ) )
      return

    has.set( saleId, mine.add( key ) )
    rows.push( [saleId, type, id, docs.get( key )?.DocNumber ?? null] )
    counts[`${how}: ${type}`] = (counts[`${how}: ${type}`] ?? 0) + 1
  }

  // The accepted sales whose order number is in a document's P.O. Number
  // (not Squarespace or Etsy, whose documents don't name them that way)
  const byNumber = Map.groupBy(
    sales.filter( s => s.status === 'accepted' && !['quickbooks', 'direct', 'squarespace', 'etsy'].includes( s.channel ) ),
    s => s.externalOrderId.toUpperCase(),
  )

  const namedBy = doc => [...new Set( (poNumber( doc ).toUpperCase().match( /[A-Z0-9-]+/g ) ?? []).flatMap( t => byNumber.get( t ) ?? [] ) )]

  // 1. The import's record
  for( const sale of sales.filter( s => s.channel === 'quickbooks' ) )
  {
    const [, kind, id] = NOTE.exec( sale.notes ?? '' ) ?? []

    if( !kind || !docs.has( `${TYPES[kind]} ${id}` ) )
    {
      report.push( `QuickBooks sale ${sale.externalOrderId}: its document isn't in the download` )
      continue
    }

    let targets = [sale.id]

    if( sale.status === 'dismissed' )
    {
      const orderIds = [...sale.notes.matchAll( /orders? ((?:#\d+(?:, | and )?)+)/g )].flatMap( m => m[1].match( /\d+/g ) ).map( Number )

      targets = [...new Set( orderIds.flatMap( o => (salesOfOrder.get( o ) ?? []).map( l => l.channelOrderId ) ) )]
        .filter( t => saleById.get( t ).status === 'accepted' )

      const named = namedBy( docs.get( `${TYPES[kind]} ${id}` ) )

      if( named.length === 1 && !targets.includes( named[0].id ) )
      {
        report.push( `QuickBooks ${kind} ${sale.externalOrderId}: names ${named[0].channel} ${named[0].externalOrderId}, not ${targets.map( t => saleById.get( t ).externalOrderId ).join( ', ' ) || 'any sale'} as imported` )
        targets = [named[0].id]
      }
    }

    if( targets.length === 1 )
      link( targets[0], TYPES[kind], id, 'import' )
    else
      report.push( `QuickBooks ${kind} ${sale.externalOrderId}: duplicates ${targets.length} sales` )
  }

  // 2. The channel's order number, for sales with no document yet
  const without = new Set( sales.filter( s => s.status === 'accepted' && !has.has( s.id ) ) )
  const taken = new Set( [...has.values()].flatMap( s => [...s] ) )

  for( const [key, doc] of docs )
  {
    const type = key.split( ' ' )[0]

    if( taken.has( key ) )
      continue

    const matches = (type === 'SalesReceipt'
      ? sales.filter( s => s.channel === 'squarespace' && s.externalOrderId === doc.PaymentRefNum?.trim() && Math.abs( Number( s.total ) - doc.TotalAmt ) <= TOLERANCE )
      : namedBy( doc )).filter( s => without.has( s ) )

    if( matches.length === 1 )
      link( matches[0].id, type, doc.Id, 'order number' )
    else if( matches.length )
      report.push( `${type} ${doc.DocNumber}: names ${matches.length} sales` )
  }

  // 3. Estimates and their invoices, both ways
  for( const [saleId, mine] of has )
    for( const key of [...mine] )
    {
      const [type, id] = key.split( ' ' )
      const other = {Invoice: 'Estimate', Estimate: 'Invoice'}[type]

      if( other && docs.has( key ) )
        for( const linkedId of linked( docs.get( key ), other ) )
          if( docs.has( `${other} ${linkedId}` ) )
            link( saleId, other, linkedId, 'estimate and invoice' )
          else
            report.push( `${type} ${docs.get( key ).DocNumber}: its ${other} (id ${linkedId}) isn't in the download` )
    }

  for( let i = 0; i < rows.length; i += 500 )
    await q( 'INSERT INTO QuickBooksDocs (channelOrderId, type, qboId, docNumber) VALUES ?', [rows.slice( i, i + 500 )] )

  // What's left
  for( const s of sales )
    if( s.status === 'accepted' && s.channel !== 'quickbooks' && !has.has( s.id ) )
      report.push( `No document: ${s.channel} ${s.externalOrderId} (${s.orderedOn}, order ${links.filter( l => l.channelOrderId === s.id ).map( l => `#${l.orderId}` ).join( ', ' ) || 'none'})` )

  const owners = {}

  for( const [saleId, mine] of has )
    for( const key of mine )
      (owners[key] ??= new Set()).add( saleId )

  for( const [key, set] of Object.entries( owners ) )
    if( set.size > 1 )
      report.push( `${key.split( ' ' )[0]} ${docs.get( key )?.DocNumber}: linked to ${set.size} sales` )

  const [{orders, linkedOrders}] = await q( `
    SELECT COUNT(*) AS orders, SUM( EXISTS( SELECT 1 FROM ChannelOrderOrders l JOIN QuickBooksDocs d ON d.channelOrderId = l.channelOrderId WHERE l.orderId = o.id ) ) AS linkedOrders
    FROM Orders o` )

  console.log( `${rows.length} links added`, counts )
  console.log( `Orders with a document: ${linkedOrders} of ${orders}` )
  console.log( report.join( '\n' ) || 'Nothing to report' )

  if( apply )
    await connection.commit()
  else
    await connection.rollback()

  console.log( apply ? `Applied to ${db}` : 'Dry run: rolled back' )
}
catch( error )
{
  await connection.rollback()
  throw error
}
finally
{
  await connection.end()
}
