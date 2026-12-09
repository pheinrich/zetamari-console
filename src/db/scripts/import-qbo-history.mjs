/*
 * One-off: imports QuickBooks Online sales history as regular Orders, with
 * phase history and shipments from the old order Google Sheet. See
 * CONTEXT.md's Channel Order (the 'quickbooks' channel) and Piece Phase
 * Change.
 *
 * Inputs:
 *   <qbo.json>     fetch-qbo-history.mjs's download
 *   <sheet.csv>    the old order sheet, downloaded as CSV: one row per item
 *                  sold, keyed by its QBO column (the receipt's or invoice's
 *                  number; a suffix like "11343a" is a later shipment of
 *                  11343)
 *   <items.csv>    QuickBooks items mapped by hand to a product SKU, or to
 *                  "Not a product" (kept on the Channel Order only)
 *
 * Every sales receipt and invoice dated FROM on becomes a Channel Order
 * on the 'quickbooks' channel, accepted, carrying the amounts: shipping
 * lines become its shipping, discount items its discount, and every
 * other item line a line of its own. Class lines and items mapped as
 * "Not a product" stay unmatched there. The product lines become an Order
 * for the matched or created customer, its built products' Pieces Ready
 * and handed off: nothing imported shows up as work to do, and Stock is
 * left alone. The sheet's rows supply each Piece's phase history (Glue ->
 * leaving Gluing, Grout -> leaving Grouting, Package -> Ready; Printed, a
 * paperwork step rather than a phase, is ignored) and the Shipments (one per tracking value, dated from
 * Package and Ship). Its dates aren't always complete or in order, so
 * what can be read is kept as it is; what can't is reported.
 *
 * Customers match by email, then name, then company; the rest are
 * created. QBO SKUs mapped in <items.csv> to another product's SKU are
 * saved as Product Aliases; mapped SKUs with no product are created as
 * hidden products.
 *
 * A sale the console already has as an Order isn't made twice: when the
 * customer, products and quantities match an Order dated from 3 days
 * before the sale to 90 days after (Artful Home is invoiced when shipped),
 * no new Order is made. If that Order came from a channel's email, the
 * sale was copied into QuickBooks by hand from it, so the channel's
 * version stands: the QuickBooks Channel Order is kept dismissed and
 * unlinked, noting what it duplicates. If the Order was entered by hand,
 * the QuickBooks Channel Order is linked to it, its only record of prices. One that only nearly matches (same customer and dates,
 * other products) is held back and reported; pair it in <pairs.csv>
 * (columns QBO and Order: a console order number, or "new") and rerun.
 *
 * Receipts already imported (by number) are skipped, so it can be rerun.
 * Ids are assigned here, so nothing else may write these tables while it
 * runs: don't use the console during an --apply.
 *
 * Usage: node src/db/scripts/import-qbo-history.mjs <qbo.json> <sheet.csv> <items.csv> --db=dev|prod [--pairs=<pairs.csv>] [--apply] [--report=<dir>]
 * Without --apply everything is inserted and then rolled back: a dry run.
 */
import { readFileSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import path from 'path'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const FROM = '2020-12-01'
const CHANNEL = 'quickbooks'
const BATCH = 500

const args = process.argv.slice( 2 )
const [qboFile, sheetFile, itemsFile] = args.filter( a => !a.startsWith( '--' ) )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const apply = args.includes( '--apply' )
const reportDir = args.find( a => a.startsWith( '--report=' ) )?.slice( 9 )
const pairsFile = args.find( a => a.startsWith( '--pairs=' ) )?.slice( 8 )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !qboFile || !sheetFile || !itemsFile || !url )
{
  console.error( 'Usage: node src/db/scripts/import-qbo-history.mjs <qbo.json> <sheet.csv> <items.csv> --db=dev|prod [--pairs=<pairs.csv>] [--apply] [--report=<dir>]' )
  process.exit( 1 )
}

// ---------------------------------------------------------------------------
// Inputs

const qbo = JSON.parse( readFileSync( qboFile, 'utf8' ) )
const sheet = csvObjects( readFileSync( sheetFile, 'utf8' ) )
const itemMap = csvObjects( readFileSync( itemsFile, 'utf8' ) )
const pairs = new Map( (pairsFile ? csvObjects( readFileSync( pairsFile, 'utf8' ) ) : []).map( r => [(r.QBO ?? '').trim(), (r.Order ?? '').trim().replace( /^#/, '' )] ) )

const norm = s => (s ?? '').toString().trim().toLowerCase()
const issues = new Map()   // {kind, qbo, detail} - written to the report, once each
const issue = ( kind, qboNumber, detail ) => issues.set( `${kind}|${qboNumber}|${detail}`, {kind, qbo: qboNumber ?? '', detail} )

// ---------------------------------------------------------------------------
// Database

const connection = await mysql.createConnection( {uri: url, dateStrings: true} )
const q = async ( sql, params ) => (await connection.query( sql, params ))[0]

const products = await q( 'SELECT id, sku, name, type FROM Products' )
const aliases = await q( 'SELECT sku, productId FROM ProductAliases' )
const people = await q( 'SELECT id, firstName, lastName, company, email FROM People' )


// Orders not from QuickBooks, for the duplicate check: by customer, each
// with its product signature
const existing = await q( `SELECT o.id, o.customerId, DATE_FORMAT( o.createdOn, '%Y-%m-%d' ) AS createdOn,
    (SELECT GROUP_CONCAT( CONCAT( co.channel, ' ', co.externalOrderId ) SEPARATOR ', ' ) FROM ChannelOrderOrders l JOIN ChannelOrders co ON co.id = l.channelOrderId WHERE l.orderId = o.id) AS channels
  FROM Orders o
  WHERE NOT EXISTS (SELECT 1 FROM ChannelOrderOrders l JOIN ChannelOrders co ON co.id = l.channelOrderId WHERE l.orderId = o.id AND co.channel = ?)`, [CHANNEL] )

const existingLines = await q( 'SELECT orderId, productId, quantity FROM OrderProducts' )
const existingById = new Map( existing.map( o => [o.id, {...o, lines: new Map()}] ) )

for( const l of existingLines )
  existingById.get( l.orderId )?.lines.set( l.productId, (existingById.get( l.orderId ).lines.get( l.productId ) ?? 0) + Number( l.quantity ) )

const ordersByCustomer = new Map()

for( const o of existingById.values() )
{
  o.signature = signature( o.lines )

  if( !ordersByCustomer.has( o.customerId ) )
    ordersByCustomer.set( o.customerId, [] )

  ordersByCustomer.get( o.customerId ).push( o )
}

const linked = new Set()

const imported = new Set( (await q( 'SELECT externalOrderId FROM ChannelOrders WHERE channel = ?', [CHANNEL] )).map( r => r.externalOrderId ) )

const nextId = {}

for( const table of ['Products', 'ProductAliases', 'Addresses', 'People', 'ChannelOrders', 'ChannelOrderLines', 'Orders', 'Pieces', 'Shipments', 'ShipmentLines', 'PiecePhaseChanges'] )
  nextId[table] = Number( (await q( `SELECT COALESCE(MAX(id), 0) + 1 AS n FROM ${table}` ))[0].n )

const rows = Object.fromEntries( Object.keys( nextId ).map( t => [t, []] ) )

rows.OrderProducts = []
rows.ChannelOrderOrders = []

const byId = {Pieces: new Map()}

function insert( table, row )
{
  const id = nextId[table]++
  const record = {id, ...row}

  rows[table].push( record )
  byId[table]?.set( id, record )

  return id
}

// ---------------------------------------------------------------------------
// Products: by SKU, alias, the hand mapping, then name

const productBySku = new Map( products.filter( p => p.sku ).map( p => [norm( p.sku ), p] ) )
const productByName = new Map( products.map( p => [norm( p.name ), p] ) )
const aliasSkus = new Map( aliases.map( a => [norm( a.sku ), a.productId] ) )
const productById = new Map( products.map( p => [p.id, p] ) )
const makesPieces = p => p && (p.type === null || p.type === 'kit')

const qboItems = new Map( qbo.Item.map( i => [i.Id, i] ) )
const notAProduct = new Set()
const mappedProduct = new Map()      // QBO item id -> product

for( const row of itemMap )
{
  const item = [...qboItems.values()].find( i => (i.FullyQualifiedName ?? i.Name) === row['QBO item'] )
  const target = (row['Product SKU (fill in, or NOT A PRODUCT)'] ?? '').trim()

  if( !item || !target )
  {
    issue( 'item map', '', `"${row['QBO item']}": ${item ? 'nothing filled in' : 'no such QuickBooks item'}` )
    continue
  }

  if( norm( target ) === 'not a product' )
  {
    notAProduct.add( item.Id )
    continue
  }

  let product = productBySku.get( norm( target ) )

  if( !product )
  {
    // A mapped SKU no product has: create it, hidden, from the QBO item
    const name = (item.Name ?? target).replace( /\s*\(deleted\)$/, '' )
    const type = /beads?/i.test( item.FullyQualifiedName ?? '' ) ? 'bead' : /mirror glass/i.test( item.FullyQualifiedName ?? '' ) ? 'mirror glass' : 'other'

    product = {id: insert( 'Products', {name, sku: target, type, description: item.Description ?? null, status: 'hidden', priceRetail: item.UnitPrice ?? null} ), sku: target, name, type}
    productBySku.set( norm( target ), product )
    productById.set( product.id, product )
  }

  mappedProduct.set( item.Id, product )

  // The QBO SKU, when it differs, means this product from now on
  if( item.Sku && norm( item.Sku ) !== norm( product.sku ) && !productBySku.has( norm( item.Sku ) ) && !aliasSkus.has( norm( item.Sku ) ) )
  {
    insert( 'ProductAliases', {sku: item.Sku, productId: product.id, channel: null, createdAt: now()} )
    aliasSkus.set( norm( item.Sku ), product.id )
  }
}

// -> {kind: 'product'|'shipping'|'discount'|'class'|'other', product?}
function classify( itemRef )
{
  if( !itemRef?.value || itemRef.value === 'SHIPPING_ITEM_ID' )
    return {kind: 'shipping'}

  const item = qboItems.get( itemRef.value )
  const path = item?.FullyQualifiedName ?? itemRef.name ?? ''

  if( mappedProduct.has( itemRef.value ) )
    return {kind: 'product', product: mappedProduct.get( itemRef.value )}

  if( notAProduct.has( itemRef.value ) )
    return {kind: 'other'}

  if( /^Discounts?:/i.test( path ) )
    return {kind: 'discount'}

  if( /^Classes:/i.test( path ) )
    return {kind: 'class'}

  if( /shipping/i.test( path ) )
    return {kind: 'shipping'}

  const product = productFor( item?.Sku ) ?? productFor( item?.Name ) ?? productByName.get( norm( item?.Name ?? itemRef.name ) )

  return product ? {kind: 'product', product} : {kind: 'other'}
}

function productFor( sku )
{
  if( !sku )
    return null

  return productBySku.get( norm( sku ) ) ?? productById.get( aliasSkus.get( norm( sku ) ) ) ?? null
}

// ---------------------------------------------------------------------------
// Customers: email, then name, then company; else created

const personByEmail = new Map()
const personByName = new Map()
const personByCompany = new Map()

for( const p of people )
{
  for( const email of norm( p.email ).split( /[,;\s]+/ ).filter( Boolean ) )
    personByEmail.set( email, p.id )

  const name = norm( [p.firstName, p.lastName].filter( Boolean ).join( ' ' ) )

  if( name && !personByName.has( name ) )
    personByName.set( name, p.id )

  if( p.company && !personByCompany.has( norm( p.company ) ) )
    personByCompany.set( norm( p.company ), p.id )
}

const qboCustomers = new Map( qbo.Customer.map( c => [c.Id, c] ) )
const personForCustomer = new Map()
const customerStats = {email: 0, name: 0, company: 0, created: 0, none: 0}

function customerFor( ref, txnDate )
{
  if( !ref?.value )
  {
    customerStats.none++
    
return null
  }

  if( personForCustomer.has( ref.value ) )
    return personForCustomer.get( ref.value )

  const c = qboCustomers.get( ref.value ) ?? {DisplayName: ref.name}
  const emails = norm( c.PrimaryEmailAddr?.Address ).split( /[,;\s]+/ ).filter( Boolean )
  const fullName = norm( [c.GivenName, c.FamilyName].filter( Boolean ).join( ' ' ) )
  let id = emails.map( e => personByEmail.get( e ) ).find( Boolean )
  let how = 'email'

  if( !id )
  {
    id = personByName.get( fullName ) ?? personByName.get( norm( c.DisplayName ) )
    how = 'name'
  }

  if( !id )
  {
    id = personByCompany.get( norm( c.CompanyName ) ) ?? personByCompany.get( norm( c.DisplayName ) )
    how = 'company'
  }

  if( !id )
  {
    const split = c.GivenName || c.FamilyName
      ? {firstName: c.GivenName ?? null, lastName: c.FamilyName ?? null}
      : c.CompanyName && norm( c.CompanyName ) === norm( c.DisplayName ) ? {firstName: null, lastName: null} : splitName( c.DisplayName )

    const addr = addressOf( c.ShipAddr ) ?? addressOf( c.BillAddr )
    const addressId = addr ? insert( 'Addresses', addr ) : null

    id = insert( 'People', {
      ...split,
      company: c.CompanyName ?? null,
      email: c.PrimaryEmailAddr?.Address ?? null,
      phone: c.PrimaryPhone?.FreeFormNumber ?? null,
      createdOn: (c.MetaData?.CreateTime ?? txnDate).slice( 0, 10 ),
      addressId,
    } )
    how = 'created'

    for( const e of emails )
      personByEmail.set( e, id )
  }

  customerStats[how]++
  personForCustomer.set( ref.value, id )

  return id
}

function splitName( name )
{
  const words = (name ?? '').trim().split( /\s+/ ).filter( Boolean )

  return words.length > 1 ? {firstName: words.slice( 0, -1 ).join( ' ' ), lastName: words.at( -1 )} : {firstName: words[0] ?? null, lastName: null}
}

function addressOf( a )
{
  if( !a || !(a.Line1 || a.City || a.PostalCode) )
    return null

  return {street1: a.Line1 ?? null, street2: [a.Line2, a.Line3].filter( Boolean ).join( ', ' ) || null, city: a.City ?? null, state: a.CountrySubDivisionCode ?? null, postalCode: a.PostalCode ?? null, country: a.Country ?? null}
}

// ---------------------------------------------------------------------------
// The sheet: rows grouped by base QBO number

const sheetByNumber = new Map()

for( const [index, row] of sheet.entries() )
{
  const raw = (row.QBO ?? '').trim()
  const base = raw.replace( /[a-z]+$/i, '' )

  if( !/^\d+$/.test( base ) )
  {
    issue( 'sheet row', raw, `row ${index + 2}: QBO column isn't a receipt number` )
    continue
  }

  if( !sheetByNumber.has( base ) )
    sheetByNumber.set( base, [] )

  sheetByNumber.get( base ).push( {...row, line: index + 2, number: raw} )
}

// m/d/yyyy or m/d/yy; m/d takes the year that puts it on or after the
// order date. Anything else, or outside 2020-2027, is unreadable.
function sheetDate( value, orderDate, number, column )
{
  const v = (value ?? '').trim()

  if( !v )
    return null

  let m = v.match( /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/ )
  let year

  if( m )
    year = m[3].length === 2 ? 2000 + Number( m[3] ) : Number( m[3] )
  else if( (m = v.match( /^(\d{1,2})\/(\d{1,2})$/ )) )
  {
    year = Number( orderDate.slice( 0, 4 ) )

    if( `${year}-${pad( m[1] )}-${pad( m[2] )}` < orderDate )
      year++
  }

  const date = m && `${year}-${pad( m[1] )}-${pad( m[2] )}`

  if( !date || year < 2020 || year > 2027 || Number( m[1] ) > 12 || Number( m[2] ) > 31 )
  {
    issue( 'unreadable date', number, `${column} "${v}"` )
    
return null
  }

  return date
}

const pad = n => String( n ).padStart( 2, '0' )
const noon = date => (date ? `${date} 12:00:00` : null)

// The console Order this sale already is, if any: the order number to link
// to, 'hold' when it only nearly matches one (reported, not imported), or
// null for a new Order. <pairs.csv> decides when it names the sale.
function duplicateOf( doc, number, customerId, ordered )
{
  const paired = pairs.get( number )

  if( paired )
  {
    if( norm( paired ) === 'new' )
      return null

    const order = existingById.get( Number( paired ) )

    if( !order )
    {
      issue( 'pairing', number, `"${paired}" isn't a console order number (or "new")` )

      return 'hold'
    }

    linked.add( order.id )

    return order.id
  }

  // A sale is entered in QuickBooks at or after its order, up to months
  // later for a channel invoiced on shipping (Artful Home); a few days'
  // slack before allows for dates entered loosely.
  const after = o => (new Date( doc.TxnDate ) - new Date( o.createdOn )) / 86_400_000
  const days = o => Math.abs( after( o ) )
  const near = (ordersByCustomer.get( customerId ) ?? []).filter( o => !linked.has( o.id ) && after( o ) >= -3 && after( o ) <= 90 )
  const want = signature( new Map( [...ordered.values()].map( e => [e.product.id, e.quantity] ) ) )
  const exact = near.filter( o => o.signature === want ).sort( ( a, b ) => days( a ) - days( b ) || a.id - b.id )[0]

  if( exact )
  {
    linked.add( exact.id )

    return exact.id
  }

  // Overlapping: a product in common, or the same family - QuickBooks
  // often records a generic SKU (ZBS) for the channel's variant (ZBS-BronzeTeal)
  const family = ( a, b ) => a && b && (a === b || b.startsWith( `${a}-` ) || a.startsWith( `${b}-` ))
  const skus = [...ordered.values()].map( e => norm( e.product.sku ) )
  const overlapping = near.filter( o => [...o.lines.keys()].some( id => ordered.has( id ) || skus.some( sku => family( sku, norm( productById.get( id )?.sku ) ) ) ) )

  if( !overlapping.length )
    return null

  issue( 'possible duplicate', number, `${doc.TxnDate} ${doc.CustomerRef?.name ?? ''}: ${[...ordered.values()].map( e => `${e.quantity} ${e.product.sku}` ).join( ', ' )}; like console order ${overlapping.map( o => `${o.id} (${o.createdOn}: ${[...o.lines].map( ( [id, n] ) => `${n} ${productById.get( id )?.sku ?? id}` ).join( ', ' )})` ).join( ' or ' )}. Not imported: pair it` )

  return 'hold'
}

// A product -> quantity map as comparable text
function signature( lines )
{
  return [...lines].map( ( [id, n] ) => `${id}:${Math.round( n * 1000 ) / 1000}` ).sort().join( ',' )
}

// The order's product a sheet row is for. Its Item is a SKU, often with a
// note after it ("ZV3 (assorted)", "ZPRe46, Assorted"): exactly, else the
// order's product whose SKU begins it (the longest such), else its
// Material's product.
function sheetProduct( row, ordered )
{
  for( const value of [row.Item, row.Material] )
  {
    const exact = productFor( value )

    if( exact && ordered.has( exact.id ) )
      return exact

    const text = norm( value )

    const prefixed = [...ordered.values()]
      .map( o => o.product )
      .filter( p => p.sku && text.startsWith( norm( p.sku ) ) && !/[a-z0-9]/.test( text.charAt( p.sku.length ) ) )
      .sort( ( a, b ) => b.sku.length - a.sku.length )[0]

    if( prefixed )
      return prefixed
  }

  return null
}

// One Shipment per tracking value: how it travelled
function transport( value )
{
  const v = (value ?? '').trim()

  if( !v || /^(unknown|;)$/i.test( v ) )
    return {transportMode: null, carrier: null, tracking: null}

  if( /^w[i]?ll call$/i.test( v ) || /^no-show$/i.test( v ) )
    return {transportMode: 'will call', carrier: null, tracking: null, note: /no-show/i.test( v ) ? 'No-show' : null}

  if( /^delivery$/i.test( v ) )
    return {transportMode: 'delivery', carrier: null, tracking: null}

  if( /^1Z[0-9A-Z]{16}$/i.test( v ) )
    return {transportMode: 'carrier pickup', carrier: 'UPS', tracking: v.toUpperCase()}

  if( /^9\d{19,25}$/.test( v.replace( /\s/g, '' ) ) || /^[A-Z]{2}\d{9}US$/i.test( v ) )
    return {transportMode: 'carrier pickup', carrier: 'USPS', tracking: v.replace( /\s/g, '' ).toUpperCase()}

  const named = v.match( /^(FedEx|ForwardAir|UPS|USPS|DHL)\s+(\S+)$/i )

  if( named )
    return {transportMode: 'carrier pickup', carrier: named[1], tracking: named[2]}

  if( /^\d{12}$/.test( v ) )
    return {transportMode: 'carrier pickup', carrier: 'FedEx', tracking: v}

  return {transportMode: 'carrier pickup', carrier: null, tracking: v}
}

// ---------------------------------------------------------------------------
// The receipts and invoices

const docs = [
  ...qbo.SalesReceipt.map( d => ({...d, kind: 'SalesReceipt'}) ),
  ...qbo.Invoice.map( d => ({...d, kind: 'Invoice'}) ),
].filter( d => d.TxnDate >= FROM ).sort( ( a, b ) => a.TxnDate.localeCompare( b.TxnDate ) || Number( a.Id ) - Number( b.Id ) )

const stats = {docs: docs.length, skipped: 0, linked: 0, dismissed: 0, held: 0, channelOrders: 0, orders: 0, channelOnly: 0, pieces: 0, shipments: 0, phaseChanges: 0, withSheet: 0, lines: {product: 0, shipping: 0, discount: 0, class: 0, other: 0}}
const usedSheet = new Set()
const seen = new Set()

for( const doc of docs )
{
  const number = doc.DocNumber || `id-${doc.Id}`

  if( imported.has( number ) || seen.has( number ) )
  {
    if( seen.has( number ) )
      issue( 'duplicate number', number, `${doc.kind} ${doc.Id} has the same number as another - skipped` )

    stats.skipped++
    continue
  }

  seen.add( number )

  // Item lines (a group's own lines included) and the amounts
  const itemLines = (doc.Line ?? []).flatMap( l =>
    l.DetailType === 'GroupLineDetail' ? (l.GroupLineDetail?.Line ?? []) : [l] ).filter( l => l.DetailType === 'SalesItemLineDetail' )

  let shipping = 0, discount = 0, subtotal = 0
  const coLines = []
  const ordered = new Map()   // productId -> {product, quantity}

  for( const l of itemLines )
  {
    const detail = l.SalesItemLineDetail
    const cls = classify( detail.ItemRef )
    const amount = Number( l.Amount ?? 0 )

    stats.lines[cls.kind]++

    if( cls.kind === 'shipping' )
    {
      shipping += amount
      continue
    }

    if( cls.kind === 'discount' )
    {
      discount += Math.abs( amount )
      continue
    }

    subtotal += amount

    const item = qboItems.get( detail.ItemRef?.value )
    const quantity = Number( detail.Qty ?? 1 )

    coLines.push( {
      sku: item?.Sku ?? null,
      description: (l.Description || item?.Name || detail.ItemRef?.name || '').slice( 0, 1024 ) || null,
      unitPrice: detail.UnitPrice ?? null,
      quantity,
      productId: cls.product?.id ?? null,
    } )

    if( cls.product && quantity > 0 )
    {
      const entry = ordered.get( cls.product.id ) ?? {product: cls.product, quantity: 0}

      entry.quantity += quantity
      ordered.set( cls.product.id, entry )
    }
  }

  for( const l of doc.Line ?? [] )
    if( l.DetailType === 'DiscountLineDetail' )
      discount += Math.abs( Number( l.Amount ?? 0 ) )

  const customerId = customerFor( doc.CustomerRef, doc.TxnDate )
  const linkTo = ordered.size ? duplicateOf( doc, number, customerId, ordered ) : null

  if( linkTo === 'hold' )
  {
    stats.held++
    continue
  }

  const shipTo = addressOf( doc.ShipAddr ) && {name: doc.CustomerRef?.name ?? null, ...addressOf( doc.ShipAddr )}
  const duplicates = linkTo ? existingById.get( linkTo ).channels : null

  const channelOrderId = insert( 'ChannelOrders', {
    channel: CHANNEL,
    externalOrderId: number,
    status: duplicates ? 'dismissed' : 'accepted',
    orderedOn: doc.TxnDate,
    paymentType: doc.kind === 'Invoice' ? 'Invoice' : doc.PaymentMethodRef?.name ?? null,
    buyerCompany: qboCustomers.get( doc.CustomerRef?.value )?.CompanyName ?? null,
    buyerName: doc.CustomerRef?.name ?? null,
    buyerEmail: doc.BillEmail?.Address ?? null,
    buyerExternalId: doc.CustomerRef?.value ?? null,
    shipTo: shipTo ? JSON.stringify( shipTo ) : null,
    linesComplete: 1,
    expectedLineCount: coLines.length,
    subtotal: round( subtotal ),
    shipping: shipping ? round( shipping ) : null,
    discount: discount ? round( discount ) : null,
    tax: doc.TxnTaxDetail?.TotalTax ? round( doc.TxnTaxDetail.TotalTax ) : null,
    total: round( doc.TotalAmt ?? 0 ),
    notes: [
      `QuickBooks ${doc.kind === 'Invoice' ? 'invoice' : 'sales receipt'} ${number} (id ${doc.Id})`,
      doc.PrivateNote,
      duplicates && `Duplicate of ${duplicates} (order #${linkTo}), which was copied into QuickBooks by hand - not linked`,
    ].filter( Boolean ).join( '\n' ),
    customerId,
    createdAt: noon( doc.TxnDate ),
  } )

  stats.channelOrders++
  coLines.forEach( ( l, i ) => insert( 'ChannelOrderLines', {channelOrderId, position: i + 1, ...l} ) )

  if( duplicates )
  {
    stats.dismissed++
    continue
  }

  if( linkTo )
  {
    if( process.env.QBO_IMPORT_DEBUG )
      console.log( `link QBO ${number} ${doc.TxnDate} -> console order ${linkTo} (${existingById.get( linkTo ).createdOn})` )

    rows.ChannelOrderOrders.push( {channelOrderId, orderId: linkTo} )
    stats.linked++
    continue
  }

  if( !ordered.size )
  {
    stats.channelOnly++
    continue
  }

  // The Order and its Pieces
  const sheetRows = sheetByNumber.get( number ) ?? []

  if( sheetRows.length )
  {
    usedSheet.add( number )
    stats.withSheet++
  }

  const requested = sheetRows.map( r => sheetDate( r['Requested Date'], doc.TxnDate, number, 'Requested Date' ) ).find( Boolean )

  const orderId = insert( 'Orders', {
    createdOn: doc.TxnDate,
    promisedDate: requested ?? null,
    promisedDateOrigin: requested ? 'explicit' : null,
    customerId,
    scheduleStale: 0,
  } )

  stats.orders++
  rows.ChannelOrderOrders.push( {channelOrderId, orderId} )

  // Sheet rows by product, each taken by one unit
  const rowsByProduct = new Map()

  for( const r of sheetRows )
  {
    const product = sheetProduct( r, ordered )

    if( !product )
    {
      issue( 'sheet item', r.number, `row ${r.line}: "${r.Item}" isn't on QuickBooks ${number}` )
      continue
    }

    if( !rowsByProduct.has( product.id ) )
      rowsByProduct.set( product.id, [] )

    rowsByProduct.get( product.id ).push( r )
  }

  // Shipments: one per tracking value the rows name, else one for all
  const shipments = new Map()   // key -> {rows, lines: Map(productId -> qty), pieces: []}

  const shipmentFor = key => {
    if( !shipments.has( key ) )
      shipments.set( key, {key, rows: [], lines: new Map(), pieces: []} )

    return shipments.get( key )
  }

  for( const r of sheetRows )
    shipmentFor( `${r.number}|${(r.Tracking ?? '').trim()}` ).rows.push( r )

  const main = () => [...shipments.values()].sort( ( a, b ) => b.rows.length - a.rows.length )[0] ?? shipmentFor( `${number}|` )

  for( const {product, quantity} of ordered.values() )
  {
    const units = Math.max( 1, Math.round( quantity ) )
    const productRows = rowsByProduct.get( product.id ) ?? []

    rows.OrderProducts.push( {orderId, productId: product.id, quantity, description: null} )

    if( productRows.length > units )
      issue( 'sheet item', number, `${productRows.length} rows of ${product.sku} for ${quantity} sold` )

    for( let u = 0; u < units; u++ )
    {
      const r = productRows[u]
      const s = r ? shipmentFor( `${r.number}|${(r.Tracking ?? '').trim()}` ) : main()

      s.lines.set( product.id, (s.lines.get( product.id ) ?? 0) + (makesPieces( product ) ? 1 : quantity / units) )

      if( !makesPieces( product ) )
        continue

      const pieceId = insert( 'Pieces', {productId: product.id, orderId, phase: 'Ready', shipmentId: null} )

      stats.pieces++
      s.pieces.push( pieceId )

      // Its phase history, from its row
      const history = r ? [
        ['Gluing', 'Grouting', product.type === 'kit' ? null : sheetDate( r.Glue, doc.TxnDate, number, 'Glue' )],
        ['Grouting', 'Finishing', product.type === 'kit' ? null : sheetDate( r.Grout, doc.TxnDate, number, 'Grout' )],
        ['Finishing', 'Ready', sheetDate( r.Package, doc.TxnDate, number, 'Package' )],
      ] : []

      for( const [fromPhase, toPhase, date] of history )
      {
        if( !date )
          continue

        insert( 'PiecePhaseChanges', {pieceId, fromPhase, toPhase, changedAt: noon( date ), source: 'import'} )
        stats.phaseChanges++
      }
    }
  }

  for( const s of shipments.values() )
  {
    if( !s.lines.size )
      continue

    const packed = latest( s.rows.map( r => sheetDate( r.Package, doc.TxnDate, number, 'Package' ) ) )
    const shipped = latest( s.rows.map( r => sheetDate( r.Ship, doc.TxnDate, number, 'Ship' ) ) )
    const how = transport( s.key.split( '|' )[1] )
    const handedOff = shipped ?? packed ?? doc.TxnDate

    const shipmentId = insert( 'Shipments', {
      orderId,
      transportMode: how.transportMode,
      carrier: how.carrier,
      service: null,
      tracking: how.tracking,
      shipTo: shipTo ? JSON.stringify( shipTo ) : null,
      notes: [
        s.rows.length ? 'Imported from the old order sheet' : 'Imported from QuickBooks: no sheet record, so dated from the sale',
        how.note,
        !how.transportMode && s.rows.length ? `Tracking column: "${s.key.split( '|' )[1]}"` : null,
      ].filter( Boolean ).join( '. ' ),
      createdOn: doc.TxnDate,
      pickedAt: noon( packed ?? handedOff ),
      packedAt: noon( packed ?? handedOff ),
      documentedAt: noon( handedOff ),
      handedOffAt: noon( handedOff ),
    } )

    stats.shipments++

    for( const [productId, quantity] of s.lines )
      insert( 'ShipmentLines', {shipmentId, productId, quantity, picked: quantity} )

    for( const pieceId of s.pieces )
      byId.Pieces.get( pieceId ).shipmentId = shipmentId
  }
}

for( const number of sheetByNumber.keys() )
  if( !usedSheet.has( number ) && !imported.has( number ) )
    issue( seen.has( number ) ? 'sheet order without products' : 'sheet order not found', number, seen.has( number )
      ? 'its QuickBooks receipt/invoice has no products (classes, fees), so it stays a Channel Order only'
      : `not among QuickBooks receipts/invoices from ${FROM}` )

// ---------------------------------------------------------------------------
// Write

const ORDER = ['Products', 'ProductAliases', 'Addresses', 'People', 'ChannelOrders', 'ChannelOrderLines', 'Orders', 'OrderProducts', 'ChannelOrderOrders', 'Shipments', 'ShipmentLines', 'Pieces', 'PiecePhaseChanges']

await connection.beginTransaction()

try
{
  for( const table of ORDER )
  {
    const list = rows[table]

    for( let i = 0; i < list.length; i += BATCH )
    {
      const chunk = list.slice( i, i + BATCH )
      const columns = Object.keys( chunk[0] )

      await connection.query( `INSERT INTO ${table} (${columns.map( c => `\`${c}\`` ).join( ', ' )}) VALUES ?`, [chunk.map( r => columns.map( c => r[c] ) )] )
    }
  }

  if( apply )
    await connection.commit()
  else
    await connection.rollback()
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

// ---------------------------------------------------------------------------
// Report

console.log( `${apply ? 'Imported' : 'Dry run (rolled back)'} into the ${db} database, from ${FROM}:` )
console.log( `  QuickBooks receipts/invoices: ${stats.docs} (${stats.skipped} already imported or duplicate)` )
console.log( `  Channel Orders: ${stats.channelOrders}, of which ${stats.channelOnly} without products (classes, fees) stay Channel Orders only, ${stats.dismissed} dismissed as copies of a channel's order already in the console, and ${stats.linked} linked to a hand-entered Order` )
console.log( `  Held back as possible duplicates of console Orders: ${stats.held} (pair them in --pairs)` )
console.log( `  Orders: ${stats.orders} (${stats.withSheet} with sheet rows); Pieces: ${stats.pieces}; Shipments: ${stats.shipments}; phase changes: ${stats.phaseChanges}` )
console.log( `  Lines: ${Object.entries( stats.lines ).map( ( [k, v] ) => `${k} ${v}` ).join( ', ' )}` )
console.log( `  Customers: ${Object.entries( customerStats ).map( ( [k, v] ) => `${k} ${v}` ).join( ', ' )}` )
console.log( `  New: ${rows.Products.length} products, ${rows.ProductAliases.length} aliases, ${rows.People.length} people, ${rows.Addresses.length} addresses` )

const byKind = [...issues.values()].reduce( ( m, i ) => m.set( i.kind, (m.get( i.kind ) ?? 0) + 1 ), new Map() )

console.log( `  Issues: ${[...byKind].map( ( [k, v] ) => `${k} ${v}` ).join( ', ' ) || 'none'}` )

if( reportDir )
{
  const file = path.join( reportDir, `qbo-import-issues-${db}.csv` )

  writeFileSync( file, ['kind,qbo,detail', ...[...issues.values()].map( i => [i.kind, i.qbo, i.detail].map( csvField ).join( ',' ) )].join( '\n' ) + '\n' )
  console.log( `  Issues listed in ${file}` )
}

// ---------------------------------------------------------------------------

function latest( dates )
{
  return dates.filter( Boolean ).sort().at( -1 ) ?? null
}

function round( n )
{
  return Math.round( Number( n ) * 100 ) / 100
}

function now()
{
  return new Date().toISOString().slice( 0, 19 ).replace( 'T', ' ' )
}

function csvField( v )
{
  const s = String( v ?? '' )

  return /[",\n]/.test( s ) ? `"${s.replace( /"/g, '""' )}"` : s
}

// RFC 4180 -> objects keyed by the header row
function csvObjects( text )
{
  const all = []
  let row = [], field = '', quoted = false

  text = text.replace( /^﻿/, '' )

  for( let i = 0; i < text.length; i++ )
  {
    const c = text[i]

    if( quoted )
    {
      if( c === '"' && text[i + 1] === '"' )
        field += text[i++]
      else if( c === '"' )
        quoted = false
      else
        field += c
    }
    else if( c === '"' )
      quoted = true
    else if( c === ',' )
    {
      row.push( field )
      field = ''
    }
    else if( c === '\n' || c === '\r' )
    {
      if( c === '\r' && text[i + 1] === '\n' )
        i++

      row.push( field )
      all.push( row )
      row = []
      field = ''
    }
    else
      field += c
  }

  if( field || row.length )
    all.push( [...row, field] )

  const [header, ...body] = all

  return body.filter( r => r.some( Boolean ) ).map( r => Object.fromEntries( header.map( ( h, i ) => [h, r[i] ?? ''] ) ) )
}
