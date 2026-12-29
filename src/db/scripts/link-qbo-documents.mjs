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
 *  3. <pairs.csv>, matched by hand: "order,<Order id>,<document>" or
 *     "<channel>,<its order number>,<document>", a document being like
 *     "Invoice 11421". An Order entered by hand has no sale to hold the
 *     document: it joins the sale that already has it, else the invoice or
 *     receipt becomes its sale, on the 'quickbooks' channel, as the
 *     history import made them.
 *  4. An invoice's estimate, and an estimate's invoices, as QuickBooks
 *     links them.
 *
 * Before those, the single link ChannelOrders used to hold, for documents
 * the previous version of the console started after the migration ran.
 *
 * Anything that names no sale, or more than one, is reported and left.
 * Rerunning adds only what's missing.
 *
 * Usage: node src/db/scripts/link-qbo-documents.mjs <qbo.json> --db=dev|prod [--pairs=<pairs.csv>] [--apply]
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
const pairsFile = args.find( a => a.startsWith( '--pairs=' ) )?.slice( 8 )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !file || !url )
{
  console.error( 'Usage: node src/db/scripts/link-qbo-documents.mjs <qbo.json> --db=dev|prod [--pairs=<pairs.csv>] [--apply]' )
  process.exit( 1 )
}

const NOTE = /^QuickBooks (invoice|sales receipt) \S+ \(id (\d+)\)/
const TYPES = {invoice: 'Invoice', 'sales receipt': 'SalesReceipt'}
const TOLERANCE = 0.5   // dollars
const FROM = '2020-12-01'   // where the history import starts; document numbers repeat before it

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

  function link( saleId, type, id, how, number = null )
  {
    const key = `${type} ${id}`
    const mine = has.get( saleId ) ?? new Set()

    if( mine.has( key ) )
      return

    has.set( saleId, mine.add( key ) )
    rows.push( [saleId, type, id, docs.get( key )?.DocNumber ?? number] )
    counts[`${how}: ${type}`] = (counts[`${how}: ${type}`] ?? 0) + 1
  }

  // The accepted sales whose order number is in a document's P.O. Number
  // (not Squarespace or Etsy, whose documents don't name them that way)
  const byNumber = Map.groupBy(
    sales.filter( s => s.status === 'accepted' && !['quickbooks', 'direct', 'squarespace', 'etsy'].includes( s.channel ) ),
    s => s.externalOrderId.toUpperCase(),
  )

  const namedBy = doc => [...new Set( (poNumber( doc ).toUpperCase().match( /[A-Z0-9-]+/g ) ?? []).flatMap( t => byNumber.get( t ) ?? [] ) )]

  for( const s of await q( 'SELECT id, qboDocType, qboDocId, qboDocNumber FROM ChannelOrders WHERE qboDocId IS NOT NULL AND qboDocType IS NOT NULL' ) )
    link( s.id, s.qboDocType, s.qboDocId, 'console', s.qboDocNumber )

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

  // 3. Matched by hand
  const pairs = pairsFile ? readFileSync( pairsFile, 'utf8' ).trim().split( /\r?\n/ ).slice( 1 ).map( l => l.split( ',' ).map( f => f.trim() ) ) : []

  for( const [kind, number, document] of pairs )
  {
    const [type, docNumber] = document.split( ' ' )
    const found = [...docs].filter( ([key, d]) => key.startsWith( `${type} ` ) && d.DocNumber === docNumber && d.TxnDate >= FROM )

    if( found.length !== 1 )
      throw new Error( `${document}: ${found.length} such documents` )

    const [key, doc] = found[0]
    let saleId

    if( kind === 'order' )
    {
      const orderId = Number( number )
      const own = salesOfOrder.get( orderId ) ?? []

      if( own.length > 1 )
        throw new Error( `Order #${orderId} has ${own.length} sales` )

      saleId = own[0]?.channelOrderId

      if( !saleId )
      {
        const [order] = await q( 'SELECT id, customerId FROM Orders WHERE id = ?', [orderId] )

        if( !order )
          throw new Error( `No order #${orderId}` )

        const holders = [...has].filter( ([, mine]) => mine.has( key ) ).map( ([id]) => id )

        if( holders.length > 1 )
          throw new Error( `${document} is on ${holders.length} sales` )

        saleId = holders[0] ?? await saleFrom( type, doc, order.customerId )
        await q( 'INSERT INTO ChannelOrderOrders (channelOrderId, orderId) VALUES (?, ?)', [saleId, orderId] )

        const joined = {channelOrderId: saleId, orderId}

        links.push( joined )
        salesOfOrder.set( orderId, [joined] )
        report.push( `Order #${orderId}: ${holders.length ? `joined ${saleById.get( saleId ).channel} sale ${saleById.get( saleId ).externalOrderId}` : `new sale from ${document}, $${doc.TotalAmt}`}` )
      }
    }
    else
    {
      const matches = sales.filter( s => s.channel === kind && s.externalOrderId === number && s.status === 'accepted' )

      if( matches.length !== 1 )
        throw new Error( `${kind} ${number}: ${matches.length} accepted sales` )

      saleId = matches[0].id
    }

    link( saleId, type, doc.Id, 'by hand' )
  }

  // 4. Estimates and their invoices, both ways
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

// An accepted 'quickbooks' Channel Order made from an invoice or receipt
async function saleFrom( type, doc, customerId )
{
  if( type === 'Estimate' )
    throw new Error( `Estimate ${doc.DocNumber} isn't a sale yet` )

  const items = new Map( qbo.Item.map( i => [i.Id, i] ) )
  const lines = []
  let shipping = 0, discount = 0, subtotal = 0

  for( const l of doc.Line )
  {
    const amount = Number( l.Amount ?? 0 )

    if( l.DetailType === 'DiscountLineDetail' )
      discount += Math.abs( amount )
    else if( l.DetailType === 'SalesItemLineDetail' )
    {
      const {ItemRef, Qty, UnitPrice} = l.SalesItemLineDetail
      const item = items.get( ItemRef?.value )

      if( ItemRef?.value === 'SHIPPING_ITEM_ID' )
        shipping += amount
      else if( amount < 0 )
        discount -= amount
      else
      {
        const [product] = item?.Sku ? await q( 'SELECT id FROM Products WHERE sku = ?', [item.Sku] ) : []

        subtotal += amount
        lines.push( [item?.Sku ?? null, (l.Description || item?.Name || '').slice( 0, 1024 ) || null, UnitPrice ?? null, Number( Qty ?? 1 ), product?.id ?? null] )
      }
    }
    else if( !['SubTotalLineDetail', 'DescriptionOnly'].includes( l.DetailType ) )
      throw new Error( `${type} ${doc.DocNumber} has a ${l.DetailType} line` )
  }

  const tax = Number( doc.TxnTaxDetail?.TotalTax ?? 0 )
  const round = n => Math.round( n * 100 ) / 100

  if( Math.abs( subtotal + shipping + tax - discount - doc.TotalAmt ) > 0.005 )
    throw new Error( `${type} ${doc.DocNumber}: its lines don't add up to $${doc.TotalAmt}` )

  const a = doc.ShipAddr

  const {insertId} = await q( 'INSERT INTO ChannelOrders SET ?', [{
    channel: 'quickbooks',
    externalOrderId: doc.DocNumber,
    status: 'accepted',
    orderedOn: doc.TxnDate,
    paymentType: type === 'Invoice' ? 'Invoice' : doc.PaymentMethodRef?.name ?? null,
    buyerCompany: qbo.Customer.find( c => c.Id === doc.CustomerRef?.value )?.CompanyName ?? null,
    buyerName: doc.CustomerRef?.name ?? null,
    buyerEmail: doc.BillEmail?.Address ?? null,
    buyerExternalId: doc.CustomerRef?.value ?? null,
    shipTo: a ? JSON.stringify( {
      name: doc.CustomerRef?.name ?? null, street1: a.Line1 ?? null, street2: [a.Line2, a.Line3, a.Line4].filter( Boolean ).join( ', ' ) || null,
      city: a.City ?? null, state: a.CountrySubDivisionCode ?? null, postalCode: a.PostalCode ?? null, country: a.Country ?? null,
    } ) : null,
    linesComplete: 1,
    expectedLineCount: lines.length,
    subtotal: round( subtotal ),
    shipping: round( shipping ) || null,
    discount: round( discount ) || null,
    tax: round( tax ) || null,
    total: doc.TotalAmt,
    notes: [`QuickBooks ${type === 'Invoice' ? 'invoice' : 'sales receipt'} ${doc.DocNumber} (id ${doc.Id})`, doc.PrivateNote].filter( Boolean ).join( '\n' ),
    customerId,
    createdAt: `${doc.TxnDate} 12:00:00`,
  }] )

  await q( 'INSERT INTO ChannelOrderLines (channelOrderId, position, sku, description, unitPrice, quantity, productId) VALUES ?', [lines.map( ( l, i ) => [insertId, i + 1, ...l] )] )

  return insertId
}
