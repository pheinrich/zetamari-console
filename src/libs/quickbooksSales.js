import { Op } from 'sequelize'

import Address from '@/db/models/Address'
import BasicEvent from '@/db/models/BasicEvent'
import ChannelOrder from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Person from '@/db/models/Person'
import Product from '@/db/models/Product'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import Role from '@/db/models/Role'
import '@/db/models/PersonRole'
import { isClassSeatLine } from '@/libs/channelOrders/accept'
import { localDate } from '@/libs/channelOrders/classSeats'
import { fetchEtsyReceipt } from '@/libs/channelOrders/etsyApi'
import { qboEnvironment, qboQuery, qboSave } from '@/libs/quickbooks'
import { upgradeSkuOf } from '@/utils/classSubstrates'
import { customerDisplayName, personName } from '@/utils/customerName'

// The QuickBooks document an accepted Channel Order becomes - see
// docs/adr/0010. The console only starts it: QuickBooks numbers it,
// computes its sales tax (Automated Sales Tax, from the ship-to), and
// anyone may finish it there.
//
//  - Squarespace: a Sales Receipt, paid by Stripe (PayPal when the buyer
//    used PayPal), deposited to Undeposited Funds, Ref no the order
//    number. An order with class seats is an Invoice instead, with the
//    payment Squarespace took recorded against it ("Class deposit" when it
//    doesn't cover the invoice).
//  - Etsy: a Sales Receipt paid by Etsy Payments into the Etsy account,
//    Ref no the first transaction id, P.O. "Etsy <order>", memo
//    "Order #<order>". Etsy collects the sales tax, so nothing is taxed.
//  - Every other channel (Faire, IndieMe, Houzz, Artful Home, ...): an
//    Estimate, P.O. the channel's order number.
//  - A direct sale (an Order entered by hand - see libs/directSales.js):
//    an Invoice, to be paid later, nothing recorded against it.
//
// Class is Retail or Wholesale (by the channel's customers; for a direct
// sale, by whether the customer is a Wholesale Customer) and WA or out of
// state (by the ship-to). Items are found by SKU: the matched
// Product's, then the channel's own.

export const QBO_DOC_LABELS = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}

const RETAIL_CHANNELS = new Set( ['squarespace', 'etsy', 'houzz'] )

// The channel of a sale made directly - an Order entered by hand
export const DIRECT_CHANNEL = 'direct'


// The channel is the customer; the ship-to is its purchaser's, not a
// billing address.
const DROP_SHIP = new Set( ['artfulhome', 'givingtree', 'plumbottom'] )

const CLASSES = {
  retail: {wa: 'Retail:Retail (WA)', out: 'Retail:Retail (Out of State)'},
  wholesale: {wa: 'Wholesale:Wholesale (WA)', out: 'Wholesale:Wholesale (out of state)'},
}

const UNDEPOSITED_FUNDS = 'Undeposited Funds'
const ETSY_ACCOUNT = 'Etsy (Zetamari)'
const ETSY_PAYMENT = 'Etsy Payments'
const CLASS_DEPOSIT_MEMO = 'Class deposit'

// The substrate a class includes, as a $0 placeholder line - by the
// class's own SKU (its Live Class SKU without the date). A seat with
// another substrate has that instead, at its item's price.
const DEFAULT_UPGRADES = {CSMirror: 'CUMCi17', CSMandala: 'CUMMdSl21', CSBirdhouse: 'CUB'}

// What it would become: 'SalesReceipt', 'Invoice', 'Estimate', or null
// (QuickBooks' own sales, which came from there).
export function qboDocTypeFor( channel, lines )
{
  if( channel === 'quickbooks' )
    return null

  if( channel === 'squarespace' )
    return lines.some( isClassSeatLine ) ? 'Invoice' : 'SalesReceipt'

  if( channel === 'etsy' )
    return 'SalesReceipt'

  if( channel === DIRECT_CHANNEL )
    return 'Invoice'

  return 'Estimate'
}

// Makes it, for an accepted Channel Order that has none yet ->
// {type, id, docNumber, total, paymentId, warnings}. Throws, having made
// nothing, when an item or setting can't be found; the customer is the
// one thing that may already have been created in QuickBooks by then.
//
// With dryRun nothing is written: -> {type, doc, payment, warnings}, the
// document as it would be sent (a customer that would be created shows
// as {new: ...}).
export async function createQboDoc( channelOrderId, {dryRun = false} = {} )
{
  const order = await ChannelOrder.findByPk( channelOrderId, {
    include: [{
      model: ChannelOrderLine, as: 'Lines',
      include: [{model: Product, attributes: ['id', 'sku', 'name']}, {model: LiveClass, attributes: ['id', 'sku', 'name', 'locationType'], include: [{model: BasicEvent, attributes: ['startDatetime']}]}],
    }, {model: QuickBooksDoc, as: 'QboDocs'}],
    order: [[{model: ChannelOrderLine, as: 'Lines'}, 'position', 'ASC']],
  } )

  if( !order )
    throw new Error( 'No such channel order' )

  if( !dryRun && (order.status !== 'accepted' || !order.customerId) )
    throw new Error( 'Accept the order first - its QuickBooks customer is the one it was accepted for' )

  if( order.QboDocs.length )
    throw new Error( `It's already QuickBooks ${order.QboDocs.map( d => `${QBO_DOC_LABELS[d.type]} ${d.docNumber ?? d.qboId}` ).join( ' and ' )}` )

  const type = qboDocTypeFor( order.channel, order.Lines )

  if( !type )
    throw new Error( 'This sale came from QuickBooks' )

  const person = order.customerId ? await Person.findByPk( order.customerId, {include: [Address, {model: Role, attributes: ['name'], through: {attributes: []}}]} ) : null

  if( !person )
    throw new Error( 'It has no customer yet' )

  const warnings = []
  const seats = await seatsByLine( order )
  const refs = await references( candidateSkus( order.Lines, [...seats.values()].flat() ) )
  const {lines, billed} = await itemLines( order, type, refs, warnings, seats )
  const shipTo = order.shipTo ?? null
  const ownAddress = person.Address ? {...person.Address.toJSON(), name: personName( person ) ?? customerDisplayName( person )} : null
  const shipAddress = shipTo ?? ownAddress
  const classes = order.Lines.some( isClassSeatLine )

  // Artful Home resells: the sale is to it, wherever its customer is
  const washington = inWashington( order.channel === 'artfulhome' ? [ownAddress] : [shipTo, ownAddress], classes )
  const taxed = order.channel !== 'etsy' && washington
  const wholesale = order.channel === DIRECT_CHANNEL ? person.Roles.some( r => r.name === 'Wholesale Customer' ) : !RETAIL_CHANNELS.has( order.channel )
  const classRef = salesClass( wholesale, washington, refs, warnings )

  for( const line of lines )
    if( line.DetailType === 'SalesItemLineDetail' && line.SalesItemLineDetail.ItemRef.value !== 'SHIPPING_ITEM_ID' )
      line.SalesItemLineDetail.TaxCodeRef = {value: taxed ? 'TAX' : 'NON'}

  const customerId = await qboCustomer( person, order, ownAddress ?? shipTo, warnings, dryRun )
  const email = order.buyerEmail || person.email || null
  const po = type === 'Estimate' ? order.externalOrderId : order.channel === 'etsy' ? `Etsy ${order.externalOrderId}` : null

  const doc = {
    CustomerRef: {value: customerId},
    TxnDate: dateOnly( order.orderedOn ) ?? undefined,
    Line: lines,
    BillAddr: qboAddress( ownAddress ?? (DROP_SHIP.has( order.channel ) ? null : shipTo) ),
    ShipAddr: qboAddress( shipAddress ),
    BillEmail: email ? {Address: email} : undefined,
    ClassRef: classRef,
    CustomField: po ? [{DefinitionId: '1', Name: 'P.O. Number', Type: 'StringType', StringValue: po.slice( 0, 31 )}] : undefined,
  }

  if( classes )
  {
    const first = firstClassDate( order.Lines )

    doc.ShipMethodRef = {value: 'Will Call', name: 'Will Call'}

    if( first )
    {
      doc.DueDate = first
      doc.ShipDate = addDays( first, -1 )
    }
  }
  else
  {
    const via = shipVia( order.shippingMethod )

    if( via )
      doc.ShipMethodRef = {value: via, name: via}
  }

  if( type === 'SalesReceipt' )
  {
    const etsy = order.channel === 'etsy'

    doc.PaymentMethodRef = refs.paymentMethod( etsy ? ETSY_PAYMENT : squarespacePayment( order.paymentType ) )
    doc.DepositToAccountRef = refs.account( etsy ? ETSY_ACCOUNT : UNDEPOSITED_FUNDS )
    doc.PaymentRefNum = etsy ? await etsyTransactionId( order, warnings ) : order.externalOrderId

    if( etsy )
      doc.PrivateNote = `Order #${order.externalOrderId}`
  }

  // A class invoice records what Squarespace took; a direct sale's is paid later
  const paid = classes && order.channel === 'squarespace' ? Number( order.total ) || 0 : 0

  const payWith = paid > 0 && {
    PaymentMethodRef: refs.paymentMethod( squarespacePayment( order.paymentType ) ),
    DepositToAccountRef: refs.account( UNDEPOSITED_FUNDS ),
  }

  refs.check()

  if( dryRun )
    return {type, doc, payment: payWith && {...payWith, TotalAmt: paid, PaymentRefNum: order.externalOrderId}, expectedTotal: expectedTotal( order ), warnings}

  const saved = await qboSave( type, doc )
  const result = {type, id: saved.Id, docNumber: saved.DocNumber ?? null, total: saved.TotalAmt, paymentId: null, warnings}

  await QuickBooksDoc.create( {channelOrderId: order.id, type, qboId: saved.Id, docNumber: saved.DocNumber ?? null} )
  await order.update( {qboCustomerId: customerId} )

  for( const seat of billed )
    await seat.update( {billedSubstrateId: seat.substrateId} )

  const expected = expectedTotal( order )

  if( expected !== null && Math.abs( expected - saved.TotalAmt ) > 0.005 )
    warnings.push( `QuickBooks' total is $${money( saved.TotalAmt )}; ${channelName( order.channel )} charged $${money( expected )}${order.channel === 'etsy' ? ' before Etsy\'s sales tax' : ''} - check the tax and discount` )

  // The class payment Squarespace took
  if( payWith )
  {
    try
    {
      const payment = await qboSave( 'Payment', {
        CustomerRef: {value: customerId},
        TotalAmt: paid,
        TxnDate: dateOnly( order.orderedOn ) ?? undefined,
        ...payWith,
        PaymentRefNum: order.externalOrderId,
        PrivateNote: paid < saved.TotalAmt - 0.005 ? CLASS_DEPOSIT_MEMO : undefined,
        Line: [{Amount: Math.min( paid, saved.TotalAmt ), LinkedTxn: [{TxnId: saved.Id, TxnType: 'Invoice'}]}],
      } )

      result.paymentId = payment.Id
      await order.update( {qboPaymentId: payment.Id} )
    }
    catch( error )
    {
      warnings.push( `The invoice was made, but its payment wasn't recorded: ${error.message}` )
    }
  }

  return result
}

// --- Lines ---

// The items in SKU order, as an Order lists its products (a class's $0
// materials line right after it), then the discount, then shipping. ->
// {lines, billed: the class seats whose substrates are among them}
async function itemLines( order, type, refs, warnings, seats )
{
  const groups = []   // [{sku, lines}]
  const billed = []

  for( const line of order.Lines )
  {
    const quantity = Number( line.quantity ) || 1

    if( isClassSeatLine( line ) )
    {
      const classSku = line.LiveClass?.sku?.split( '-' )[0]

      if( !classSku )
        throw new Error( `${line.LiveClass?.name ?? line.description}: the class has no SKU, so its QuickBooks item can't be found` )

      const item = refs.item( classSku )
      const date = classDate( line.LiveClass )
      const deposit = /\bdeposit\b/i.test( line.description ?? '' )
      const price = deposit && item?.UnitPrice ? item.UnitPrice : Number( line.unitPrice ) || item?.UnitPrice || 0
      const group = {sku: classSku, lines: [salesLine( item, quantity, price, [item?.Description, date].filter( Boolean ).join( '\n' ) )]}

      const upgradeSku = DEFAULT_UPGRADES[classSku]
      const mine = seats.get( line.id ) ?? []
      const online = line.LiveClass?.locationType === 'online'
      const upgraded = new Map()   // SKU -> how many
      let included = Math.max( 0, quantity - mine.length )   // seats the console knows nothing about

      for( const seat of mine )
      {
        const sku = upgradeSkuOf( seat.Substrate )

        if( !sku && !online )
          billed.push( seat )   // making nothing, so no materials
        else if( !sku || sku === upgradeSku )
        {
          included++

          if( sku )
            billed.push( seat )
        }
        else if( refs.find( sku ) )
        {
          upgraded.set( sku, (upgraded.get( sku ) ?? 0) + 1 )
          billed.push( seat )
        }
        else
        {
          included++
          warnings.push( `QuickBooks has no item ${sku}, so the ${seat.Substrate.name} upgrade isn't on the invoice` )
        }
      }

      const materials = included > 0 && upgradeSku && refs.item( upgradeSku )

      if( materials )
        group.lines.push( salesLine( materials, included, 0, `Materials included: ${materials.Name}` ) )
      else if( included > 0 && !upgradeSku )
        warnings.push( `No default materials line for ${classSku}` )

      for( const [sku, count] of upgraded )
      {
        const upgrade = refs.find( sku )
        const upgradePrice = upgrade.UnitPrice || 0

        group.lines.push( salesLine( upgrade, count, upgradePrice, `Upgrade: ${upgrade.Name}` ) )

        if( !upgradePrice )
          warnings.push( `${sku} has no price in QuickBooks - set the upgrade's on the invoice` )
      }

      groups.push( group )
      continue
    }

    const item = refs.item( line.Product?.sku, line.sku )

    if( item )
      groups.push( {sku: line.Product?.sku ?? item.Sku ?? line.sku, lines: [salesLine( item, quantity, Number( line.unitPrice ?? item.UnitPrice ?? 0 ), lineDescription( order, line, item ) )]} )
  }

  const lines = groups.sort( (a, b) => bySku( a.sku, b.sku ) ).flatMap( g => g.lines )

  const discount = Number( order.discount ) || 0

  if( discount > 0 )
    lines.push( {DetailType: 'DiscountLineDetail', Amount: discount, DiscountLineDetail: {PercentBased: false}} )

  const shipping = Number( order.shipping ) || 0

  if( shipping > 0 )
    lines.push( {DetailType: 'SalesItemLineDetail', Amount: shipping, SalesItemLineDetail: {ItemRef: {value: 'SHIPPING_ITEM_ID'}}} )

  return {lines, billed}
}

// The class seats each class line bought, with their substrates -> Map(
// line id -> seats): those enrolled from it, then the customer's own if it
// was already entered by hand.
async function seatsByLine( order )
{
  const lines = order.Lines.filter( l => l.liveClassId )

  if( !lines.length )
    return new Map()

  const options = {include: [{model: Product, as: 'Substrate', attributes: ['id', 'sku', 'name']}], order: [['id', 'ASC']]}
  const standing = {status: {[Op.ne]: 'cancelled'}}
  const enrolled = await LiveClassAttendee.findAll( {...options, where: {...standing, channelOrderLineId: lines.map( l => l.id )}} )
  const byHand = order.customerId ? await LiveClassAttendee.findAll( {...options, where: {...standing, channelOrderLineId: null, qboInvoiceId: null, customerId: order.customerId, liveClassId: lines.map( l => l.liveClassId )}} ) : []

  return new Map( lines.map( l => [
    l.id,
    [...enrolled.filter( s => s.channelOrderLineId === l.id ), ...byHand.filter( s => s.liveClassId === l.liveClassId )].slice( 0, Number( l.quantity ) || 1 ),
  ] ) )
}

// The Order page's SKU order: natural ('A2' before 'A10'), case ignored,
// none last
function bySku( a, b )
{
  if( !a || !b )
    return !a - !b

  return a.localeCompare( b, undefined, {numeric: true, sensitivity: 'base'} )
}

// The QuickBooks item's own description. A direct sale's line also
// carries what the customer asked for (the Order line's description).
function lineDescription( order, line, item )
{
  if( order.channel === DIRECT_CHANNEL )
    return [item.Description, line.description].map( text ).filter( Boolean ).join( '\n' ) || undefined

  return item.Description || line.description
}

function salesLine( item, qty, unitPrice, description )
{
  return {
    DetailType: 'SalesItemLineDetail',
    Amount: round( qty * unitPrice ),
    Description: description || undefined,
    SalesItemLineDetail: {ItemRef: {value: item.Id, name: item.Name}, Qty: qty, UnitPrice: unitPrice},
  }
}

function classDate( liveClass )
{
  const starts = (liveClass?.BasicEvents ?? []).map( e => +new Date( e.startDatetime ) )

  return starts.length ? localDate( Math.min( ...starts ) ) : null
}

function firstClassDate( lines )
{
  return lines.filter( isClassSeatLine ).map( l => classDate( l.LiveClass ) ).filter( Boolean ).sort()[0] ?? null
}

// --- QuickBooks lists ---

// Items (by SKU), payment methods, accounts and classes, looked up by
// name. Anything missing is collected and reported at once by check().
async function references( skus )
{
  const [items, {methods, accounts, classes}] = await Promise.all( [itemsBySku( skus ), lists()] )

  const bySku = new Map( items.filter( i => i.Sku ).map( i => [i.Sku.trim().toLowerCase(), i] ) )
  const missing = new Set()

  const named = (list, key, label) => name => {
    const found = list.find( x => x[key] === name )

    if( !found )
      missing.add( `${label} "${name}"` )

    return found ? {value: found.Id, name} : undefined
  }

  return {
    // The first of the SKUs given that's a QuickBooks item's
    item: ( ...skus ) => {
      const wanted = skus.filter( Boolean )
      const found = wanted.map( s => bySku.get( s.trim().toLowerCase() ) ).find( Boolean )

      if( !found )
        missing.add( wanted.length ? `item with SKU ${wanted.join( ' or ' )}` : 'item for a line with no SKU' )

      return found ?? null
    },
    find: sku => bySku.get( sku.trim().toLowerCase() ) ?? null,   // may not be there
    paymentMethod: named( methods, 'Name', 'payment method' ),
    account: named( accounts, 'FullyQualifiedName', 'account' ),
    salesClass: named( classes, 'FullyQualifiedName', 'class' ),
    check: () => {
      if( missing.size )
        throw new Error( `Not found in QuickBooks: ${[...missing].join( ', ' )}` )
    },
  }
}

// Every SKU a line's item could have: the Product's, the channel's, a
// class's (its Live Class SKU without the date), its default upgrade and
// those of its seats.
function candidateSkus( lines, seats )
{
  const skus = lines.flatMap( l => {
    const classSku = l.LiveClass?.sku?.split( '-' )[0]

    return [l.Product?.sku, l.sku, classSku, DEFAULT_UPGRADES[classSku]]
  } )

  return [...new Set( [...skus, ...seats.map( s => upgradeSkuOf( s.Substrate ) )].filter( Boolean ).map( s => s.trim() ) )]
}

// Only the items wanted, by SKU, 50 to a query: the whole list (~1,500
// items, ~5 s a page) is too slow for a request.
async function itemsBySku( skus )
{
  const chunks = []

  for( let i = 0; i < skus.length; i += 50 )
    chunks.push( skus.slice( i, i + 50 ) )

  const pages = await Promise.all( chunks.map( chunk => qboQuery( 'Item', `SELECT * FROM Item WHERE Active = true AND Sku IN (${chunk.map( s => `'${quote( s )}'` ).join( ', ' )}) MAXRESULTS 1000` ) ) )

  return pages.flat()
}

// Payment methods, accounts and classes - short lists that rarely
// change, kept for an hour per server process.
const LISTS_TTL = 60 * 60 * 1000
let cachedLists = null

async function lists()
{
  if( cachedLists?.environment === qboEnvironment() && cachedLists.fetchedAt > Date.now() - LISTS_TTL )
    return cachedLists

  const [methods, accounts, classes] = await Promise.all( [
    qboQuery( 'PaymentMethod', 'SELECT * FROM PaymentMethod MAXRESULTS 1000' ),
    qboQuery( 'Account', 'SELECT * FROM Account WHERE Active = true MAXRESULTS 1000' ),
    qboQuery( 'Class', 'SELECT * FROM Class WHERE Active = true MAXRESULTS 1000' ),
  ] )

  cachedLists = {environment: qboEnvironment(), fetchedAt: Date.now(), methods, accounts, classes}

  return cachedLists
}

function salesClass( wholesale, washington, refs, warnings )
{
  if( washington === null )
  {
    warnings.push( 'No ship-to state, so no QuickBooks class was set' )

    return undefined
  }

  return refs.salesClass( CLASSES[wholesale ? 'wholesale' : 'retail'][washington ? 'wa' : 'out'] )
}

// true / false, or null when none of the addresses (best first) says.
// Classes are taught in Washington, so a class invoice without one counts
// as WA.
function inWashington( addresses, isClass )
{
  for( const address of addresses.filter( Boolean ) )
  {
    const state = stateOf( address )?.toLowerCase()
    const country = text( address.country ).toLowerCase()

    if( state )
      return state === 'wa' || state === 'washington'

    if( country && !US.includes( country ) )
      return false
  }

  return isClass ? true : null
}

const US = ['us', 'usa', 'united states', 'united states of america']

// Its state, or one written into a free-form line ("Madison, WI  53704")
function stateOf( address )
{
  if( text( address.state ) )
    return text( address.state )

  const lines = [address.street1, address.street2, address.city].filter( Boolean ).join( '\n' )

  return [...lines.matchAll( /,\s*([A-Z]{2})\b(?:\s+\d{5}(?:-\d{4})?)?\s*$/gm )].at( -1 )?.[1] ?? null
}

// Squarespace's payment ("CC: VISA", "PayPal", "Link", "Apple Pay", ...)
// -> the QuickBooks payment method: Squarespace takes cards through Stripe.
function squarespacePayment( paymentType )
{
  return /paypal/i.test( paymentType ?? '' ) ? 'PayPal' : 'Stripe'
}

// The channel's delivery mechanism, in the names QuickBooks sales use.
function shipVia( method )
{
  const m = method ?? ''

  if( !m.trim() )
    return null

  if( /pick ?up|will call/i.test( m ) )
    return 'Will Call'

  if( /\bUPS\b/.test( m ) )
    return /ground/i.test( m ) ? 'UPS Ground' : m.replace( /[®™]/g, '' ).trim().slice( 0, 30 )

  if( /express/i.test( m ) )
    return 'USPS Priority Express'

  if( /priority/i.test( m ) )
    return /international|intl/i.test( m ) ? 'USPS Priority Intl' : 'USPS Priority'

  if( /ground advantage/i.test( m ) )
    return 'USPS Ground Adv'

  if( /first class/i.test( m ) )
    return 'USPS First Class'

  return m.replace( /[®™]/g, '' ).replace( /\s*\(.*\)$/, '' ).trim().slice( 0, 30 )
}

// Etsy's first transaction id: from the line, else from Etsy's API (orders
// taken in before ids were kept).
async function etsyTransactionId( order, warnings )
{
  const stored = order.Lines.find( l => l.externalLineId )?.externalLineId

  if( stored )
    return stored

  try
  {
    const {lines} = await fetchEtsyReceipt( order.externalOrderId )
    const id = lines.find( l => l.externalLineId )?.externalLineId

    if( id )
      return id
  }
  catch( error )
  {
    warnings.push( `Etsy: ${error.message}` )
  }

  warnings.push( 'No Etsy transaction id - fill in the Ref no by hand' )

  return undefined
}

// --- Customer ---

// Their QuickBooks customer: the one an earlier sale of theirs was made
// for (a QuickBooks sale imported into the console, or a document made
// from a Channel Order), else the one with their email, else the one
// named as they are; else a new one. People share emails, so one with
// their email but another name isn't taken - moving a document to the
// right customer afterwards detaches its payment in QuickBooks. That's
// warned about, since it may be the same customer after all.
async function qboCustomer( person, order, address, warnings, dryRun )
{
  const earlier = await ChannelOrder.findOne( {
    where: {customerId: person.id, channel: 'quickbooks'},
    attributes: ['buyerExternalId'],
    order: [['orderedOn', 'DESC']],
  } )

  const made = await ChannelOrder.findOne( {
    where: {customerId: person.id, qboCustomerId: {[Op.ne]: null}},
    attributes: ['qboCustomerId'],
    order: [['id', 'DESC']],
  } )

  const known = made?.qboCustomerId ?? earlier?.buyerExternalId

  if( known )
  {
    const [found] = await qboQuery( 'Customer', `SELECT * FROM Customer WHERE Id = '${known}'` )

    if( found && found.Active !== false )
      return found.Id
  }

  const email = person.email || order.buyerEmail
  let otherName = null

  if( email )
  {
    const sharing = await qboQuery( 'Customer', `SELECT * FROM Customer WHERE PrimaryEmailAddr = '${quote( email )}' AND Active = true` ).catch( () => [] )

    const found = sharing.find( c => isSameCustomer( person, c ) )

    if( found )
      return found.Id

    otherName = sharing[0]?.DisplayName ?? null
  }

  const displayName = customerDisplayName( person )

  const warnOfOther = how => otherName && warnings.push(
    `${how} customer "${displayName}": QuickBooks has their email under "${otherName}". If that's the same customer, merge the two in QuickBooks` )

  const [byName] = await qboQuery( 'Customer', `SELECT * FROM Customer WHERE DisplayName = '${quote( displayName )}'` )

  if( byName )
  {
    if( byName.Active === false )
      throw new Error( `QuickBooks customer "${displayName}" is inactive - make them active there, or rename one of them` )

    warnOfOther( 'Used' )

    return byName.Id
  }

  warnOfOther( 'Made a new' )

  const customer = {
    DisplayName: displayName.slice( 0, 100 ),
    GivenName: person.firstName || undefined,
    FamilyName: person.lastName || undefined,
    PrimaryEmailAddr: email ? {Address: email} : undefined,
    PrimaryPhone: (person.phone || order.buyerPhone) ? {FreeFormNumber: person.phone || order.buyerPhone} : undefined,
    BillAddr: qboAddress( address, {withName: false} ),
    ShipAddr: qboAddress( order.shipTo ?? address, {withName: false} ),
  }

  if( dryRun )
    return {new: customer}

  return (await qboSave( 'Customer', customer )).Id
}

// Whether a QuickBooks customer with someone's email is them, by name: the
// same company or full name, or the same last name with first names that
// start alike (Kim and Kimberly, Mary Beth and Mary). Someone with no name
// has only their email to go by.
export function isSameCustomer( person, customer )
{
  const words = text => (text ?? '').normalize( 'NFD' ).replace( /[\u0300-\u036f.'\u2019]/g, '' ).toLowerCase().match( /[a-z0-9]+/g ) ?? []
  const plain = text => words( text ).filter( w => w !== 'and' ).join( ' ' )
  const mine = [person.company, personName( person )].map( plain ).filter( Boolean )

  if( !mine.length )
    return true

  const theirName = [customer.GivenName, customer.FamilyName].filter( Boolean ).join( ' ' )
  const theirs = [customer.DisplayName, customer.CompanyName, theirName].map( plain ).filter( Boolean )

  if( mine.some( name => theirs.includes( name ) ) )
    return true

  // Without separate name fields, the display name's last word is the last name
  const parts = words( customer.DisplayName )
  const last = plain( customer.FamilyName ) || (parts.at( -1 ) ?? '')
  const first = customer.GivenName ? words( customer.GivenName ) : parts.slice( 0, -1 )
  const alike = ( a, b ) => a === b || (a.length > 2 && b.length > 2 && a.slice( 0, 3 ) === b.slice( 0, 3 ))

  return !!last && plain( person.lastName ) === last && words( person.firstName ).some( a => a !== 'and' && first.some( b => alike( a, b ) ) )
}

// --- Helpers ---

// A document's address starts with the recipient's name, as QuickBooks'
// own forms do; a customer record's doesn't (QuickBooks adds the name
// itself), and neither carries a company line - the user fills one in
// when it's wanted. A US address leaves out its country.
function qboAddress( a, {withName = true} = {} )
{
  if( !a || !(a.street1 || a.city || a.postalCode) )
    return undefined

  const lines = [withName ? a.name : null, a.street1, a.street2]
    .map( l => (l == null ? '' : String( l )).trim() )
    .filter( (l, i, all) => l && all.findIndex( x => x?.toLowerCase() === l.toLowerCase() ) === i )

  const country = text( a.country )

  return {
    ...Object.fromEntries( lines.slice( 0, 4 ).map( (l, i) => [`Line${i + 1}`, l] ) ),
    City: a.city || undefined,
    CountrySubDivisionCode: a.state || undefined,
    PostalCode: zip( a ) || undefined,
    Country: country && !US.includes( country.toLowerCase() ) ? country : undefined,
  }
}

// What the buyer was charged for what the document carries: the items,
// less discount, plus shipping, plus the sales tax QuickBooks also adds
// (Etsy remits its own). null for estimates, whose channel totals are
// payouts or lack prices.
function expectedTotal( order )
{
  if( !['squarespace', 'etsy'].includes( order.channel ) || order.Lines.some( isClassSeatLine ) )
    return null

  const subtotal = Number( order.subtotal )

  if( !Number.isFinite( subtotal ) || order.subtotal === null )
    return null

  return round( subtotal - (Number( order.discount ) || 0) + (Number( order.shipping ) || 0) + (order.channel === 'etsy' ? 0 : Number( order.tax ) || 0) )
}

function dateOnly( value )
{
  if( !value )
    return null

  return typeof value === 'string' ? value.slice( 0, 10 ) : value.toISOString().slice( 0, 10 )
}

function addDays( date, days )
{
  const d = new Date( `${date}T12:00:00Z` )

  d.setUTCDate( d.getUTCDate() + days )

  return d.toISOString().slice( 0, 10 )
}

// A US ZIP stored as a number loses its leading zero ("1969")
function zip( a )
{
  const code = a.postalCode == null ? '' : String( a.postalCode ).trim()

  return /^\d{4}$/.test( code ) && (!a.country || US.includes( a.country.trim().toLowerCase() )) ? `0${code}` : code
}

// A field as trimmed text, whatever it holds ('' for none)
function text( v )
{
  return (v == null ? '' : String( v )).trim()
}

const round = n => Math.round( n * 100 ) / 100
const money = n => Number( n ).toFixed( 2 )
const quote = s => s.replace( /\\/g, '\\\\' ).replace( /'/g, '\\\'' )
const channelName = c => ({squarespace: 'Squarespace', etsy: 'Etsy'})[c] ?? c
