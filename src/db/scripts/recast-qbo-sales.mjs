/*
 * One-off: recasts QuickBooks copies of channel sales as the channel's
 * own Channel Orders - the Faire, Squarespace, Artful Home, IndieMe and
 * Houzz counterpart of import-etsy-history.mjs. Each such sale was
 * entered in QuickBooks by hand, and import-qbo-history.mjs made it a
 * QuickBooks Channel Order and an Order. Here the sale becomes an
 * accepted Channel Order on its channel, linked to the same Order(s) in
 * place of the QuickBooks one, which is unlinked and dismissed with a note
 * naming what it duplicates. The Orders themselves - Pieces, phase
 * history, Shipments - are untouched.
 *
 * A sale is only taken when QuickBooks itself names the channel's order,
 * in fields the history import didn't keep - so <qbo.json>, the download
 * fetch-qbo-history.mjs made, is read again for them:
 *
 *   faire        P.O. Number "Faire AJBDYYWBBT" - the order from Faire's
 *                API (FAIRE_API_KEY)
 *   squarespace  a Stripe sale's reference number is the order number,
 *                a PayPal sale's the PayPal payment Squarespace recorded -
 *                the order from Squarespace's Commerce API
 *                (SQUARESPACE_API_KEY); its total and date must agree
 *   artfulhome   P.O. Number "PO# 2108757-AT7859" on Artful Home's invoices
 *   indieme      P.O. Number "IndieMe 112912"
 *   houzz        P.O. Number "Houzz 1760-1001-5389-1501"
 *
 * Artful Home, IndieMe and Houzz have no API to ask, so their Channel
 * Orders are rebuilt from the QuickBooks copy - its date, buyer, ship-to,
 * lines and amounts - under the channel's own order number, and say so in
 * their notes. Sales of one order entered as several are linked to all
 * their Orders. Anything that doesn't resolve cleanly is reported, not
 * guessed at, as are QuickBooks copies with no Order to recast onto
 * (sales voided in QuickBooks).
 *
 * The buyer gets the channel as a CustomerSource if they lack it.
 *
 * Usage: node src/db/scripts/recast-qbo-sales.mjs --db=dev|prod --channel=<channel> --qbo=<qbo.json> [--apply]
 * Without --apply everything is done and then rolled back: a dry run.
 */
import { readFileSync } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const arg = name => args.find( a => a.startsWith( `--${name}=` ) )?.slice( name.length + 3 )
const db = arg( 'db' )
const channel = arg( 'channel' )
const qboPath = arg( 'qbo' )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

// How each channel appears among a customer's CustomerSources (as
// libs/channelOrders/accept.js has them)
const CHANNELS = {
  faire: {name: 'Faire', sourceType: 'retail', sourceName: 'Faire'},
  squarespace: {name: 'Squarespace', sourceType: 'website', sourceName: 'SquareSpace'},
  artfulhome: {name: 'Artful Home', sourceType: 'retail', sourceName: 'Artful Home', rebuilt: true},
  indieme: {name: 'IndieMe', sourceType: 'retail', sourceName: 'IndieMe', rebuilt: true},
  houzz: {name: 'Houzz', sourceType: 'retail', sourceName: 'Houzz', rebuilt: true},
}

if( !url || !CHANNELS[channel] || !qboPath )
{
  console.error( `Usage: node src/db/scripts/recast-qbo-sales.mjs --db=dev|prod --channel=${Object.keys( CHANNELS ).join( '|' )} --qbo=<qbo.json> [--apply]` )
  process.exit( 1 )
}

const CH = CHANNELS[channel]
const TOLERANCE = 0.5   // dollars between a sale's total and the channel's

const round = n => Math.round( n * 100 ) / 100
const pacificDate = date => new Intl.DateTimeFormat( 'en-CA', {timeZone: 'America/Los_Angeles'} ).format( new Date( date ) )
const daysApart = ( a, b ) => Math.abs( new Date( a ) - new Date( b ) ) / 864e5
const wait = ms => new Promise( resolve => setTimeout( resolve, ms ) )

// --- QuickBooks: every sale's channel order reference, by its QuickBooks
// id ('invoice 46000' / 'sales receipt 45928', as the Channel Order's
// notes give it)

const qbo = JSON.parse( readFileSync( qboPath, 'utf8' ) )
const poNumber = doc => (doc.CustomField ?? []).find( f => f.Name === 'P.O. Number' && f.StringValue )?.StringValue?.trim() ?? ''

const PO_PATTERNS = {
  faire: /\bFaire\s*#?\s*([A-Z0-9]{10})\b/i,
  indieme: /\bIndieMe\s*#?\s*(\d+)\b/i,
  houzz: /\bHouzz\s*#?\s*(\d{4}-\d{4}-\d{4}-\d{4})\b/i,
}

const qboDocs = new Map( [
  ...qbo.Invoice.map( doc => [`invoice ${doc.Id}`, doc] ),
  ...qbo.SalesReceipt.map( doc => [`sales receipt ${doc.Id}`, doc] ),
] )

// --- The channels' own orders

async function faireOrder( id )
{
  const response = await fetch( `https://www.faire.com/external-api/v2/orders/bo_${id.toLowerCase()}`, {headers: {'X-FAIRE-ACCESS-TOKEN': process.env.FAIRE_API_KEY}} )

  await wait( 150 )

  if( !response.ok )
    return {error: `Faire returned ${response.status}`}

  const order = await response.json()
  const cents = money => (money?.amount_minor ?? 0) / 100
  const live = order.items.filter( i => i.state !== 'CANCELED' )

  const lines = (live.length ? live : order.items).map( item => ({
    sku: item.sku || null,
    description: [item.product_name, item.variant_name && item.variant_name !== 'default' ? item.variant_name : null].filter( Boolean ).join( ', ' ) || null,
    unitPrice: cents( item.price ?? {amount_minor: item.price_cents} ),
    quantity: item.quantity,
  }) )

  const costs = order.payout_costs ?? {}
  const fee = cents( costs.payout_fee )
  const percent = costs.commission_bps != null ? `${costs.commission_bps / 100}% Commission` : 'Commission'
  const a = order.address

  return {
    state: order.state,
    orderedOn: pacificDate( order.created_at ),
    fields: {
      requestedShipDate: order.requested_ship_date ? pacificDate( order.requested_ship_date ) : null,
      buyerCompany: a?.company_name || a?.name || null,
      buyerName: [order.customer?.first_name, order.customer?.last_name].filter( Boolean ).join( ' ' ) || null,
      buyerPhone: a?.phone_number || null,
      shipTo: a ? {
        name: a.name || null, company: a.company_name || null, street1: a.address1 || null, street2: a.address2 || null,
        city: a.city || null, state: a.state_code || a.state || null, postalCode: a.postal_code || null,
        country: a.country_code || a.country || null, phone: a.phone_number || null, email: null,
      } : null,
      subtotal: round( lines.reduce( ( n, l ) => n + l.unitPrice * l.quantity, 0 ) ),
      discount: cents( costs.total_brand_discounts ) || null,
      commission: round( cents( costs.commission ) + fee ),
      commissionLabel: fee ? `${percent} + payout fee` : percent,
      total: costs.total_payout ? cents( costs.total_payout ) : null,
    },
    lines,
    totals: [cents( costs.subtotal_before_brand_discounts ), cents( costs.subtotal_after_brand_discounts ), cents( costs.total_payout )],
  }
}

async function squarespaceAll( path, key )
{
  const headers = {Authorization: `Bearer ${process.env.SQUARESPACE_API_KEY}`, 'User-Agent': 'console-history-import'}
  const results = []
  let next = `https://api.squarespace.com/1.0/commerce/${path}?${new URLSearchParams( {modifiedAfter: '2009-01-01T00:00:00Z', modifiedBefore: new Date().toISOString()} )}`

  while( next )
  {
    const response = await fetch( next, {headers} )
    const page = await response.json().catch( () => ({}) )

    if( !response.ok )
      throw new Error( `Squarespace ${path} returned ${response.status}` )

    results.push( ...page[key] )
    next = page.pagination?.hasNextPage ? `https://api.squarespace.com/1.0/commerce/${path}?cursor=${page.pagination.nextPageCursor}` : null
    await wait( 250 )
  }

  return results
}

function squarespaceOrder( order, payments )
{
  const money = m => Number( m?.value ?? 0 )
  const b = order.billingAddress ?? {}
  const s = order.shippingAddress
  const name = a => [a?.firstName, a?.lastName].filter( Boolean ).join( ' ' ) || null
  const payment = payments.get( order.id )
  const refunded = money( order.refundedTotal )

  const lines = (order.lineItems ?? []).map( l => ({
    sku: l.sku || null,
    description: [l.productName, ...(l.variantOptions ?? []).map( v => `${v.optionName}: ${v.value}` ),
      ...(l.customizations ?? []).map( c => `${c.label}: ${c.value}` )].filter( Boolean ).join( ', ' ) || null,
    unitPrice: money( l.unitPricePaid ),
    quantity: l.quantity,
  }) )

  return {
    orderedOn: pacificDate( order.createdOn ),
    refunded,
    fields: {
      shippingMethod: order.shippingLines?.[0]?.method || order.shippingOptionName || null,
      paymentType: payment?.provider === 'PAYPAL' ? 'PayPal' : payment?.creditCardType ? `CC: ${payment.creditCardType}` : null,
      buyerName: name( b ),
      buyerEmail: order.customerEmail || null,
      buyerPhone: b.phone || null,
      shipTo: s ? {
        name: name( s ), company: null, street1: s.address1 || null, street2: s.address2 || null, city: s.city || null,
        state: s.state || null, postalCode: s.postalCode || null, country: s.countryCode || null, phone: s.phone || null,
        email: order.customerEmail || null,
      } : null,
      subtotal: money( order.subtotal ),
      shipping: money( order.shippingTotal ) || null,
      discount: money( order.discountTotal ) || null,
      tax: money( order.taxTotal ) || null,
      total: money( order.grandTotal ),
    },
    lines,
    totals: [money( order.grandTotal )],
  }
}

// --- The recast

const connection = await mysql.createConnection( {uri: url, dateStrings: true} )
const q = async ( sql, params ) => (await connection.query( sql, params ))[0]

await connection.beginTransaction()

const stats = {recast: 0, sales: 0, linkedOrders: 0, sources: 0, lines: 0, matchedLines: 0}
const report = {unresolved: [], disagree: [], misnamed: [], notFound: [], exists: [], noOrder: [], states: {}}

try
{
  // Accepted QuickBooks Channel Orders, by the QuickBooks document each copies
  const copies = await q( `
    SELECT o.*, (SELECT GROUP_CONCAT( l.orderId ) FROM ChannelOrderOrders l WHERE l.channelOrderId = o.id) AS orderIds
    FROM ChannelOrders o WHERE o.channel = 'quickbooks' AND o.status = 'accepted'` )

  const existing = new Set( (await q( 'SELECT externalOrderId FROM ChannelOrders WHERE channel = ?', [channel] )).map( r => r.externalOrderId ) )

  let squarespace = null

  if( channel === 'squarespace' )
  {
    const [orders, transactions] = [await squarespaceAll( 'orders', 'result' ), await squarespaceAll( 'transactions', 'documents' )]
    const payments = new Map()
    const byPayPal = new Map()

    for( const t of transactions )
      for( const p of t.payments ?? [] )
      {
        if( t.salesOrderId && !payments.has( t.salesOrderId ) ) payments.set( t.salesOrderId, p )
        if( p.provider === 'PAYPAL' && p.externalTransactionId ) byPayPal.set( p.externalTransactionId, t.salesOrderId )
      }

    squarespace = {byNumber: new Map( orders.map( o => [Number( o.orderNumber ), o] ) ), byId: new Map( orders.map( o => [o.id, o] ) ), byPayPal, payments}
    console.log( `Squarespace: ${orders.length} orders, ${transactions.length} transactions` )
  }

  // The channel order each sale names
  const label = ( copy, doc ) => `QuickBooks ${copy.externalOrderId} (${copy.orderedOn}, $${copy.total}${doc ? `, ${doc.CustomerRef?.name}` : ''})`
  const groups = new Map()   // externalOrderId -> [copy]

  for( const copy of copies )
  {
    const key = copy.notes?.match( /^QuickBooks (invoice|sales receipt) \S+ \(id (\d+)\)/ )
    const doc = key && qboDocs.get( `${key[1]} ${key[2]}` )

    if( !doc )
      continue

    let id = null

    if( channel === 'artfulhome' )
    {
      if( !/artful\s*home/i.test( doc.CustomerRef?.name ?? '' ) )
        continue

      id = poNumber( doc ).replace( /^P\.?O\.?\s*#?\s*/i, '' ).toUpperCase()

      if( !/^\d+-AT\d+$/.test( id ) )
      {
        report.unresolved.push( `${label( copy, doc )}: P.O. Number "${poNumber( doc )}"` )
        continue
      }
    }
    else if( channel === 'squarespace' )
    {
      const method = doc.PaymentMethodRef?.name ?? ''
      const ref = doc.PaymentRefNum?.trim()
      let order = null

      if( /paypal/i.test( method ) && ref )
        order = squarespace.byId.get( squarespace.byPayPal.get( ref ) )
      else if( /stripe/i.test( method ) || (!method && /^\d{3,5}$/.test( ref ?? '' )) )
        order = /^\d{3,5}$/.test( ref ?? '' ) ? squarespace.byNumber.get( Number( ref ) ) : null
      else
        continue

      if( !order )
      {
        report.unresolved.push( `${label( copy, doc )}: ${method || 'no payment method'} reference "${ref ?? ''}" is no Squarespace order` )
        continue
      }

      if( Math.abs( Number( order.grandTotal.value ) - Number( doc.TotalAmt ) ) >= TOLERANCE || daysApart( order.createdOn, doc.TxnDate ) > 14 )
      {
        report.disagree.push( `${label( copy, doc )}: Squarespace ${order.orderNumber} is ${pacificDate( order.createdOn )}, $${order.grandTotal.value}` )
        continue
      }

      id = String( order.orderNumber ).padStart( 5, '0' )
    }
    else
    {
      const match = poNumber( doc ).match( PO_PATTERNS[channel] )

      if( !match )
        continue

      id = match[1].toUpperCase()
    }

    // Nothing to recast onto: voided in QuickBooks, or never an Order
    if( !copy.orderIds )
    {
      report.noOrder.push( `${label( copy, doc )}${/void/i.test( doc.PrivateNote ?? '' ) ? ' - voided' : ''}` )
      continue
    }

    groups.set( id, [...(groups.get( id ) ?? []), copy] )
  }

  const products = await q( 'SELECT id, sku FROM Products WHERE sku IS NOT NULL' )
  const aliases = await q( 'SELECT productId, sku FROM ProductAliases' )
  const productBySku = new Map( [...aliases.map( a => [a.sku.trim().toLowerCase(), a.productId] ), ...products.map( p => [p.sku.trim().toLowerCase(), p.id] )] )

  for( let [id, group] of groups )
  {
    let qboLabel = group.map( c => label( c ) ).join( ' + ' )

    if( existing.has( id ) )
    {
      report.exists.push( `${CH.name} ${id}: ${qboLabel} - already a ${CH.name} Channel Order` )
      continue
    }

    let order

    if( channel === 'faire' )
    {
      order = await faireOrder( id )

      if( order.error )
      {
        report.notFound.push( `Faire ${id}: ${qboLabel} - ${order.error}` )
        continue
      }

      report.states[order.state] = (report.states[order.state] ?? 0) + 1

      // A P.O. Number can name the wrong order: a sale far from every
      // figure Faire has for it isn't taken - nor, of several naming the
      // same order, any but the best fit unless together they add up
      const off = total => Math.min( ...order.totals.filter( Boolean ).map( t => Math.abs( t - total ) / t ) )

      const kept = group.length > 1 && off( group.reduce( ( n, c ) => n + Number( c.total ), 0 ) ) <= 0.1
        ? group
        : [...group].sort( ( a, b ) => off( Number( a.total ) ) - off( Number( b.total ) ) ).slice( 0, 1 ).filter( c => off( Number( c.total ) ) <= 0.25 )

      for( const c of group.filter( c => !kept.includes( c ) ) )
        report.misnamed.push( `${label( c )}: names Faire ${id} ($${order.totals.join( ' / $' )}), which it doesn't fit` )

      if( !kept.length )
        continue

      group = kept
      qboLabel = group.map( c => label( c ) ).join( ' + ' )
    }
    else if( channel === 'squarespace' )
      order = squarespaceOrder( squarespace.byNumber.get( Number( id ) ), squarespace.payments )
    else
    {
      // Rebuilt from the QuickBooks copies
      const first = [...group].sort( ( a, b ) => a.orderedOn.localeCompare( b.orderedOn ) )[0]

      const sum = key => {
        const n = group.reduce( ( t, c ) => t + Number( c[key] ?? 0 ), 0 )

        return n ? round( n ) : null
      }

      const lines = []

      for( const c of group )
        lines.push( ...(await q( 'SELECT sku, description, unitPrice, quantity, productId, liveClassId FROM ChannelOrderLines WHERE channelOrderId = ? ORDER BY position', [c.id] )) )

      order = {
        orderedOn: first.orderedOn,
        fields: {
          buyerCompany: channel === 'artfulhome' ? 'Artful Home' : first.buyerCompany,
          buyerName: channel === 'artfulhome' ? null : first.buyerName,
          buyerEmail: channel === 'artfulhome' ? null : first.buyerEmail,
          shipTo: first.shipTo,
          subtotal: sum( 'subtotal' ),
          shipping: sum( 'shipping' ),
          discount: sum( 'discount' ),
          tax: sum( 'tax' ),
          total: sum( 'total' ) ?? 0,
        },
        lines,
        rebuilt: true,
      }
    }

    const shipTo = order.fields.shipTo
    const customerIds = [...new Set( group.map( c => c.customerId ).filter( Boolean ) )]
    const orderIds = [...new Set( group.flatMap( c => (c.orderIds ?? '').split( ',' ).filter( Boolean ).map( Number ) ) )]

    const qboTotal = group.reduce( ( n, c ) => n + Number( c.total ), 0 )

    if( order.totals && !order.totals.some( t => Math.abs( t - qboTotal ) < TOLERANCE ) )
      report.disagree.push( `${CH.name} ${id} ($${order.totals.join( ' / $' )}): ${qboLabel} - recast all the same, as QuickBooks names it` )

    const [inserted] = await connection.query( 'INSERT INTO ChannelOrders SET ?', [{
      channel,
      externalOrderId: id,
      status: 'accepted',
      orderedOn: order.orderedOn,
      linesComplete: 1,
      expectedLineCount: order.lines.length,
      ...order.fields,
      shipTo: shipTo ? (typeof shipTo === 'string' ? shipTo : JSON.stringify( shipTo )) : null,
      notes: [
        order.refunded ? `Refunded $${order.refunded}` : null,
        order.rebuilt
          ? `Rebuilt from ${qboLabel}: ${CH.name}'s own record of it wasn't available`
          : `From ${CH.name}'s records, in place of ${qboLabel}`,
        `${group.length > 1 ? 'Those were' : 'That was'} copied into QuickBooks by hand`,
      ].filter( Boolean ).join( '\n' ),
      customerId: customerIds.length === 1 ? customerIds[0] : null,
      createdAt: new Date( `${order.orderedOn}T12:00:00` ),
    }] )

    const channelOrderId = inserted.insertId

    for( const [i, line] of order.lines.entries() )
    {
      const productId = line.productId ?? (line.sku ? productBySku.get( line.sku.trim().toLowerCase() ) ?? null : null)

      await q( 'INSERT INTO ChannelOrderLines SET ?', [{channelOrderId, position: i + 1, ...line, productId}] )
      stats.lines++
      if( productId ) stats.matchedLines++
    }

    for( const orderId of orderIds )
      await q( 'INSERT INTO ChannelOrderOrders (channelOrderId, orderId) VALUES (?, ?)', [channelOrderId, orderId] )

    for( const c of group )
    {
      const linked = (c.orderIds ?? '').split( ',' ).filter( Boolean )

      await q( 'DELETE FROM ChannelOrderOrders WHERE channelOrderId = ?', [c.id] )
      await q(
        "UPDATE ChannelOrders SET status = 'dismissed', notes = CONCAT_WS( '\\n', notes, ? ) WHERE id = ?",
        [`Duplicate of ${CH.name} ${id}${linked.length ? ` (order #${linked.join( ', #' )})` : ''}, which was copied into QuickBooks by hand - not linked`, c.id],
      )
    }

    for( const customerId of customerIds )
    {
      const [has] = await q( 'SELECT 1 FROM CustomerSources WHERE customerId = ? AND sourceName = ?', [customerId, CH.sourceName] )

      if( !has )
      {
        await q( 'INSERT INTO CustomerSources (customerId, sourceType, sourceName, firstSeenOn) VALUES (?, ?, ?, ?)', [customerId, CH.sourceType, CH.sourceName, order.orderedOn] )
        stats.sources++
      }
    }

    stats.recast++
    stats.sales += group.length
    stats.linkedOrders += orderIds.length
  }

  console.log( `${CH.name}: recast ${stats.sales} QuickBooks sales as ${stats.recast} ${CH.name} Channel Orders (${stats.lines} lines, ${stats.matchedLines} matched to products), linked to ${stats.linkedOrders} Orders; ${CH.name} added as a source for ${stats.sources} customers` )

  if( Object.keys( report.states ).length )
    console.log( 'Faire order states:', report.states )

  for( const [key, title] of [
    ['disagree', 'Totals or dates that disagree'],
    ['unresolved', 'Not recast - QuickBooks\' reference doesn\'t resolve'],
    ['misnamed', 'Not recast - QuickBooks names an order it doesn\'t fit'],
    ['notFound', 'Not recast - the channel has no such order'],
    ['exists', 'Not recast - already a Channel Order'],
    ['noOrder', 'Not recast - the QuickBooks copy has no Order'],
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
  console.error( error.stack )
  process.exitCode = 1
}
finally
{
  await connection.end()
}
