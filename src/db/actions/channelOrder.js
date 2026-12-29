'use server'

import { notFound, unauthorized } from 'next/navigation'

import PostalMime from 'postal-mime'
import { Op, Sequelize } from 'sequelize'

import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import InboundEmail from '@/db/models/InboundEmail'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Person from '@/db/models/Person'
import Product from '@/db/models/Product'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import sequelize from '@/db/sequelize'
import { seedDiscountIfEligible } from '@/db/actions/person'
import { qboConnection } from '@/libs/quickbooks'
import { linkInvoicesOfEstimates, qboDocsView, qboDocUrl } from '@/libs/quickbooksDocs'
import { createQboDoc, qboDocTypeFor } from '@/libs/quickbooksSales'
import { markOrdersScheduleStale } from '@/db/actions/scheduling'
import { acceptChannelOrder as accept, isClassSeatLine, previewAccept, unacceptChannelOrder as unaccept } from '@/libs/channelOrders/accept'
import { liveClassOptions } from '@/libs/channelOrders/classSeats'
import { etsyConnection } from '@/libs/channelOrders/etsyApi'
import { MATCHABLE_STATUSES, matchUnmatchedLinesWithSku, rememberAlias } from '@/libs/channelOrders/matching'
import { deleteInboundEmail as deleteEmail, processInboundEmail, refreshChannelOrderFromApi, undoInboundEmail as undoProcessing } from '@/libs/channelOrders/ingest'
import { isPdf, readPdf } from '@/libs/channelOrders/pdf'
import { auth } from '@/libs/auth'
import { customerFullName } from '@/utils/customerName'

// Review of order intake - Channel Orders staged from sales-channel
// emails, and the Inbound Emails they came from (CONTEXT.md's Order
// intake section). `raw` (the stored email, up to MBs) is left out of
// every list query; only readInboundEmail() decodes it, for one email.

const EMAIL_LIST_ATTRIBUTES = ['id', 'messageId', 'fromAddress', 'subject', 'sentAt', 'receivedAt', 'channel', 'kind', 'status', 'error', 'channelOrderId']

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
}

export async function readChannelOrders()
{
  await requireSession()

  // QuickBooks history (import-qbo-history.mjs) is thousands of already-
  // accepted Channel Orders with nothing to review, and direct sales
  // (libs/directSales.js) are Orders entered by hand - both reached from
  // their Orders, not listed here.
  const orders = await ChannelOrder.findAll( {where: {channel: {[Op.notIn]: ['quickbooks', 'direct']}}, order: [['createdAt', 'DESC']]} )

  if( !orders.length )
    return []

  const summaries = await lineSummaries( orders.map( o => o.id ) )

  return orders.map( o => ({...o.toJSON(), lineCount: 0, matchedCount: 0, lineTotal: null, ...summaries[o.id]}) )
}

// Line and matched-line counts per Channel Order id, plus the sum of its
// priced lines, grouped rather than eager-loading every line. The sum
// stands in for the amount of an order whose channel reports no total
// (Artful Home's prices are only on its lines) - see channelOrderFormat's
// orderAmount() - but only when every line is priced, so a missing price
// shows as no amount rather than a total that's too low.
async function lineSummaries( channelOrderIds )
{
  if( !channelOrderIds.length )
    return {}

  const rows = await ChannelOrderLine.findAll( {
    where: {channelOrderId: channelOrderIds},
    attributes: [
      'channelOrderId',
      [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'lineCount'],
      [Sequelize.fn( 'COUNT', Sequelize.fn( 'COALESCE', Sequelize.col( 'productId' ), Sequelize.col( 'liveClassId' ) ) ), 'matchedCount'],
      [Sequelize.fn( 'COUNT', Sequelize.literal( 'unitPrice * quantity' ) ), 'pricedCount'],
      [Sequelize.fn( 'SUM', Sequelize.literal( 'unitPrice * quantity' ) ), 'lineTotal'],
    ],
    group: ['channelOrderId'],
  } )

  return Object.fromEntries( rows.map( r => {
    const lineCount = Number( r.get( 'lineCount' ) )
    const priced = lineCount > 0 && Number( r.get( 'pricedCount' ) ) === lineCount

    return [r.channelOrderId, {
      lineCount,
      matchedCount: Number( r.get( 'matchedCount' ) ),
      lineTotal: priced ? Number( r.get( 'lineTotal' ) ).toFixed( 2 ) : null,
    }]
  } ) )
}

export async function readChannelOrder( id )
{
  await requireSession()

  const order = await ChannelOrder.findByPk( id, {
    include: [{model: ChannelOrderLine, as: 'Lines', include: [{model: Product, attributes: ['id', 'name', 'sku']}, {model: LiveClass, attributes: ['id', 'name']}]}, {model: QuickBooksDoc, as: 'QboDocs'}],
    order: [[{model: ChannelOrderLine, as: 'Lines'}, 'position', 'ASC']],
  } )

  if( !order )
    notFound()

  const lineIds = order.Lines.map( l => l.id )

  const [emails, links, seats] = await Promise.all( [
    InboundEmail.findAll( {where: {channelOrderId: id}, attributes: EMAIL_LIST_ATTRIBUTES, order: [['receivedAt', 'ASC']]} ),
    ChannelOrderOrder.findAll( {where: {channelOrderId: id}, order: [['orderId', 'ASC']]} ),
    lineIds.length ? LiveClassAttendee.findAll( {where: {channelOrderLineId: lineIds}, attributes: ['id', 'liveClassId', 'channelOrderLineId']} ) : [],
  ] )

  // The Order(s) it was accepted into - several once one has been split -
  // and the Live Classes its class seats were enrolled in.
  return {
    ...order.toJSON(),
    Lines: order.Lines.map( l => ({...l.toJSON(), classSeat: isClassSeatLine( l ), seatCount: seats.filter( a => a.channelOrderLineId === l.id ).length}) ),
    emails: emails.map( e => e.toJSON() ),
    orderIds: links.map( l => l.orderId ),
    liveClassIds: [...new Set( seats.map( a => a.liveClassId ) )],
    qbo: {
      becomes: qboDocTypeFor( order.channel, order.Lines ),
      ...qboDocsView( order.QboDocs ),
    },
  }
}

// Every Product, in just enough detail to pick one as a line's match
// (~1,600 rows; the picker ranks and filters them in the browser).
export async function readProductOptions()
{
  await requireSession()

  const products = await Product.findAll( {attributes: ['id', 'sku', 'name', 'status'], order: [['sku', 'ASC']]} )

  return products.map( p => p.toJSON() )
}

// Lines still to be matched to a Product, each with its order, for the
// unmatched-lines queue: on orders under review, or with `accepted` also
// on accepted ones (history - e.g. recast QuickBooks sales). Class seats
// aren't Products - they're matched to a class on their order's page.
export async function readUnmatchedLines( {accepted = false} = {} )
{
  await requireSession()

  const lines = await ChannelOrderLine.findAll( {
    where: {productId: null, liveClassId: null},
    include: [{model: ChannelOrder, where: {status: accepted ? MATCHABLE_STATUSES : 'new'}, attributes: ['id', 'channel', 'externalOrderId', 'orderedOn', 'buyerCompany', 'buyerName', 'status']}],
    order: [['sku', 'ASC'], ['id', 'ASC']],
  } )

  return lines.filter( l => !isClassSeatLine( l ) ).map( l => l.toJSON() )
}

// Live Classes a class-seat line can be matched to: recent and upcoming
// ones, plus any of `include` (classes lines are already matched to).
export async function readLiveClassOptions( include = [] )
{
  await requireSession()

  return liveClassOptions( {include: include.filter( Boolean ).map( Number )} )
}

// Matches a class-seat line to a Live Class (or unmatches it, with
// liveClassId null), on an order still under review.
export async function matchChannelOrderLineClass( lineId, liveClassId )
{
  await requireSession()

  const line = await ChannelOrderLine.findByPk( lineId, {include: [{model: ChannelOrder, attributes: ['status']}]} )

  if( !line )
    notFound()

  if( line.ChannelOrder.status !== 'new' )
    return {error: `This order is ${line.ChannelOrder.status} - restore it to new first`}

  if( liveClassId && !await LiveClass.count( {where: {id: liveClassId}} ) )
    return {error: 'That class no longer exists'}

  await line.update( {liveClassId: liveClassId ?? null, productId: null} )

  return {success: true}
}

// Matches one Channel Order Line to a Product (or unmatches it, with
// productId null), on an order under review or accepted - on an accepted
// one it only records what the channel sold; the Order keeps its Pieces.
// With `remember`, the line's SKU also becomes a Product Alias - so later
// orders with that SKU match on arrival - and every other unmatched line
// with the same SKU is matched now. Returns how many other lines that
// matched.
export async function matchChannelOrderLine( lineId, productId, {remember = false} = {} )
{
  await requireSession()

  const line = await ChannelOrderLine.findByPk( lineId, {include: [{model: ChannelOrder, attributes: ['status', 'channel']}]} )

  if( !line )
    notFound()

  if( !MATCHABLE_STATUSES.includes( line.ChannelOrder.status ) )
    return {error: `This order is ${line.ChannelOrder.status} - restore it to new first`}

  if( productId && !await Product.count( {where: {id: productId}} ) )
    return {error: 'That product no longer exists'}

  return sequelize.transaction( async transaction => {
    await line.update( {productId: productId ?? null}, {transaction} )

    let alsoMatched = 0, remembered = false

    if( remember && productId && line.sku )
    {
      remembered = await rememberAlias( line.sku, productId, line.ChannelOrder.channel, transaction )
      alsoMatched = await matchUnmatchedLinesWithSku( line.sku, productId, transaction )
    }

    return {success: true, remembered, alsoMatched}
  } )
}

// --- Accepting into an Order (see libs/channelOrders/accept.js) ---

// What the Accept dialog needs: blockers, lines, customer candidates.
export async function readAcceptPreview( id )
{
  await requireSession()

  const order = await ChannelOrder.findByPk( id, {include: [{model: QuickBooksDoc, as: 'QboDocs', attributes: ['id']}]} )

  if( !order )
    notFound()

  const [preview, connection] = await Promise.all( [previewAccept( order ), qboConnection()] )

  // What QuickBooks document accepting can start, when it's connected
  const type = qboDocTypeFor( order.channel, preview.lines.map( l => ({liveClassId: l.classSeat ? true : null}) ) )

  return {...preview, qbo: type && !order.QboDocs.length ? {type, connected: connection.connected, environment: connection.environment} : null}
}

// People matching typed text by name, company or email - for choosing a
// customer other than the suggested ones.
export async function searchCustomers( text )
{
  await requireSession()

  const words = (text ?? '').trim().split( /\s+/ ).filter( w => w.length > 1 ).slice( 0, 4 )

  if( !words.length )
    return []

  const people = await Person.findAll( {
    where: {[Op.and]: words.map( w => ({[Op.or]: ['firstName', 'lastName', 'company', 'email'].map( c => ({[c]: {[Op.like]: `%${w}%`}}) )}) )},
    attributes: ['id', 'firstName', 'lastName', 'company', 'email'],
    limit: 20,
  } )

  return people.map( p => ({
    id: p.id,
    label: customerFullName( p ),
    email: p.email,
  }) )
}

export async function acceptChannelOrder( id, choices )
{
  await requireSession()

  try
  {
    const result = await accept( id, choices )

    if( result.orderId )
      await markOrdersScheduleStale( [result.orderId] )

    // Enough classes may now earn the customer the returning-student discount
    if( result.seatCount )
      await seedDiscountIfEligible( result.customerId )

    // Its QuickBooks document, when asked for - a failure there doesn't
    // undo the accept: it can be retried from the order's page
    let qbo = null

    if( choices?.quickbooks )
      qbo = await createQboDoc( id ).then( withQboUrl, error => ({error: error.message}) )

    return {success: true, ...result, qbo}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Starts its QuickBooks document, for an accepted order that has none
// (not asked for on accepting, or that failed then).
export async function createChannelOrderQboDoc( id )
{
  await requireSession()

  try
  {
    return {success: true, ...withQboUrl( await createQboDoc( id ) )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Looks for the invoice made in QuickBooks from its estimate ->
// {success, checked, found: [{channelOrderId, docNumber}]} or {error}.
export async function checkChannelOrderQbo( id )
{
  await requireSession()

  try
  {
    return {success: true, ...await linkInvoicesOfEstimates( [id] )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

const withQboUrl = doc => ({...doc, url: qboDocUrl( doc.type, doc.id )})

export async function unacceptChannelOrder( id )
{
  await requireSession()

  try
  {
    return {success: true, ...await unaccept( id )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Dismissing parks an order that won't become an Order (a test, a
// duplicate); restoring returns it to 'new'.
// 'accepted' is set only by accepting it into an Order, not here.
export async function setChannelOrderStatus( id, status )
{
  await requireSession()

  if( !['new', 'dismissed'].includes( status ) )
    return {error: `Can't set a channel order to ${status} here`}

  const order = await ChannelOrder.findByPk( id )

  if( !order )
    notFound()

  if( order.status === 'accepted' )
    return {error: 'This order has already been accepted'}

  await order.update( {status} )

  return {success: true}
}

// Completes a Faire/Etsy order from its API - see refreshChannelOrderFromApi().
export async function refreshChannelOrder( id )
{
  await requireSession()

  const order = await ChannelOrder.findByPk( id )

  if( !order )
    notFound()

  try
  {
    return {success: true, ...await refreshChannelOrderFromApi( order )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Whether Etsy's API is set up and connected, for the Channel Orders page.
export async function readEtsyConnection()
{
  await requireSession()

  return etsyConnection()
}

export async function readInboundEmails()
{
  await requireSession()

  const emails = await InboundEmail.findAll( {
    attributes: EMAIL_LIST_ATTRIBUTES,
    include: [{model: ChannelOrder, attributes: ['id', 'channel', 'externalOrderId', 'status', 'total', 'subtotal']}],
    order: [['receivedAt', 'DESC']],
  } )

  // Line sums only for the orders whose channel reported no amount
  // (Artful Home's), the only ones orderAmount() falls back to them for.
  const unpriced = emails.map( e => e.ChannelOrder ).filter( o => o && o.total === null && o.subtotal === null )
  const summaries = await lineSummaries( [...new Set( unpriced.map( o => o.id ) )] )

  return emails.map( e => {
    const email = e.toJSON()

    if( email.ChannelOrder )
      email.ChannelOrder.lineTotal = summaries[email.ChannelOrder.id]?.lineTotal ?? null

    return email
  } )
}

// One email with its decoded bodies and headers, for viewing the source.
// An order PDF taken from a forward (see ingest.js's ingestPdf()) has
// neither: it comes with `pdf: true` and its text as the parsers read it,
// a line per text run - the PDF itself is served by
// /api/inbound-emails/[id]/pdf.
export async function readInboundEmail( id )
{
  await requireSession()

  const email = await InboundEmail.findByPk( id, {include: [{model: ChannelOrder, attributes: ['id', 'channel', 'externalOrderId', 'status']}]} )

  if( !email )
    notFound()

  const {raw, ...rest} = email.toJSON()

  if( isPdf( raw ) )
  {
    const pdfText = await readPdf( raw )
      .then( ({items}) => items.map( i => `p${i.page}  ${Math.round( i.x )},${Math.round( i.y )}  ${i.str}` ).join( '\n' ) )
      .catch( error => `(Couldn't read the PDF: ${error.message})` )

    return {...rest, pdf: true, pdfText, html: null, text: null, headers: [], source: null}
  }

  const parsed = await PostalMime.parse( raw )

  return {
    ...rest,
    html: parsed.html ?? null,
    text: parsed.text ?? null,
    headers: parsed.headers.map( h => ({key: h.key, value: h.value}) ),
    source: Buffer.from( raw ).toString( 'utf8' ),
  }
}

// "Redo": run the current parsers over a stored email again, replacing
// its Channel Order's lines with what the email says (forced - see
// processInboundEmail()). An accepted/dismissed order is left unchanged.
export async function reprocessInboundEmail( id )
{
  await requireSession()

  const email = await InboundEmail.findByPk( id )

  if( !email )
    notFound()

  return processInboundEmail( email, null, {force: true} )
}

// Batch "Redo" over the given emails - reprocessInboundEmail() for each.
// Counts those still failing, and those parsed but left unchanged because
// their channel order was already reviewed.
export async function reprocessInboundEmails( ids )
{
  await requireSession()

  const emails = await InboundEmail.findAll( {where: {id: ids}} )
  let failed = 0, unchanged = 0

  for( const email of emails )
  {
    const result = await processInboundEmail( email, null, {force: true} )

    if( result.status === 'failed' )
      failed += 1
    else if( result.status === 'parsed' && !result.updated )
      unchanged += 1
  }

  return {total: emails.length, failed, unchanged}
}

// "Undo": back to unprocessed - see ingest.js's undoInboundEmail().
export async function undoInboundEmail( id )
{
  await requireSession()

  const email = await InboundEmail.findByPk( id )

  if( !email )
    notFound()

  try
  {
    await undoProcessing( email )

    return {success: true}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Batch "Undo" - undoInboundEmail() for each of the given emails that has
// been processed. Any that can't be (a channel order past 'new') are left
// and counted.
export async function undoInboundEmails( ids )
{
  return eachDetached( ids, {status: {[Op.ne]: 'received'}}, undoProcessing )
}

// Run an undo/delete over the given emails (narrowed by `where`), one at
// a time so each sees what the last did to a shared channel order.
async function eachDetached( ids, where, action )
{
  await requireSession()

  const emails = await InboundEmail.findAll( {where: {...where, id: ids}} )
  let failed = 0

  for( const email of emails )
  {
    try
    {
      await action( email )
    }
    catch
    {
      failed += 1
    }
  }

  return {total: emails.length, failed}
}

// Delete one stored email - see ingest.js's deleteInboundEmail().
export async function deleteInboundEmail( id )
{
  await requireSession()

  const email = await InboundEmail.findByPk( id )

  if( !email )
    notFound()

  try
  {
    await deleteEmail( email )

    return {success: true}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Batch delete - deleteInboundEmail() for each of the given emails. Any
// that can't go (a channel order past 'new' still linked) are left and
// counted.
export async function deleteInboundEmails( ids )
{
  return eachDetached( ids, {}, deleteEmail )
}
