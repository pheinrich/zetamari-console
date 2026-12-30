import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import sequelize from '@/db/sequelize'
import { qboEnvironment, qboQuery } from '@/libs/quickbooks'

// The QuickBooks documents a sale is linked to, and finding the invoices
// made from its estimates. An estimate is invoiced in QuickBooks when the
// order ships, which the console only learns by asking: once a day
// (api/cron/quickbooks) or from a page's "Check QuickBooks" button. It
// only reads - see docs/adr/0010.

const BATCH = 100   // ids per query

// What was billed comes first, the estimate it came from after
const TYPE_ORDER = ['Invoice', 'SalesReceipt', 'Estimate']

// The document in QuickBooks' own web app.
export function qboDocUrl( type, id )
{
  const host = qboEnvironment() === 'production' ? 'https://qbo.intuit.com' : 'https://app.sandbox.qbo.intuit.com'

  return type && id ? `${host}/app/${type.toLowerCase()}?txnId=${id}` : null
}

// Estimates whose invoice isn't known yet
const isUninvoiced = docs => docs.some( d => d.type === 'Estimate' ) && !docs.some( d => d.type === 'Invoice' )

// A sale's documents for display -> {docs: [{id, type, docNumber, url,
// linkedByHand, canUnlink}], canCheck}, canCheck when an invoice could still turn up.
export function qboDocsView( docs )
{
  return {
    docs: [...docs]
      .sort( ( a, b ) => TYPE_ORDER.indexOf( a.type ) - TYPE_ORDER.indexOf( b.type ) || a.id - b.id )
      .map( d => ({id: d.id, type: d.type, docNumber: d.docNumber ?? d.qboId, url: qboDocUrl( d.type, d.qboId ), linkedByHand: d.linkedByHand, canUnlink: true}) ),
    canCheck: isUninvoiced( docs ),
  }
}

// Looks up the sales' estimates that have no invoice yet (every sale's,
// without `channelOrderIds`) and links the invoices QuickBooks says were
// made from them -> {checked, found: [{channelOrderId, docNumber}]}.
export async function linkInvoicesOfEstimates( channelOrderIds = null )
{
  const rows = await QuickBooksDoc.findAll( {where: channelOrderIds ? {channelOrderId: channelOrderIds} : {type: ['Estimate', 'Invoice']}} )
  const bySale = Map.groupBy( rows, r => r.channelOrderId )
  const estimates = [...bySale.values()].filter( isUninvoiced ).flat().filter( d => d.type === 'Estimate' )

  if( !estimates.length )
    return {checked: 0, found: []}

  const estimateIds = [...new Set( estimates.map( e => e.qboId ) )]
  const invoiceIds = new Map()   // estimate id -> its invoices' ids

  for( const estimate of await byId( 'Estimate', estimateIds ) )
    invoiceIds.set( estimate.Id, (estimate.LinkedTxn ?? []).filter( t => t.TxnType === 'Invoice' ).map( t => t.TxnId ) )

  const invoices = new Map( (await byId( 'Invoice', [...new Set( [...invoiceIds.values()].flat() )] )).map( i => [i.Id, i] ) )
  const found = []

  for( const estimate of estimates )
    for( const id of invoiceIds.get( estimate.qboId ) ?? [] )
      if( invoices.has( id ) )
        found.push( {channelOrderId: estimate.channelOrderId, type: 'Invoice', qboId: id, docNumber: invoices.get( id ).DocNumber ?? null, linkedByHand: estimate.linkedByHand} )

  // The button and the daily check may find the same one at once
  if( found.length )
    await QuickBooksDoc.bulkCreate( found, {ignoreDuplicates: true} )

  return {checked: estimateIds.length, found: found.map( ({channelOrderId, docNumber}) => ({channelOrderId, docNumber}) )}
}

const DOC_NAMES = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate', Payment: 'payment'}

// Forgets one of a sale's documents (a QuickBooksDoc's id). One linked by
// hand (or found from an estimate that was) just goes: see forgetLinked().
// One the console started goes only once it's been
// deleted or voided in QuickBooks, so another can be started. Throws when
// it's still there, or QuickBooks can't say. An invoice's payment must be
// gone as well: a new invoice would record it a second time.
// -> {type, docNumber, orderId}
export async function unlinkQboDoc( id )
{
  const doc = await QuickBooksDoc.findByPk( id, {include: [{model: ChannelOrder, attributes: ['id', 'channel', 'qboPaymentId']}]} )

  if( !doc )
    throw new Error( 'It\'s already unlinked' )

  if( doc.linkedByHand )
    return {type: doc.type, docNumber: doc.docNumber ?? doc.qboId, orderId: await forgetLinked( doc )}

  const name = `${DOC_NAMES[doc.type]} ${doc.docNumber ?? doc.qboId}`

  if( await isLive( doc.type, doc.qboId ) )
    throw new Error( `${name} is still in QuickBooks - delete or void it there first` )

  const paymentId = doc.type === 'Invoice' ? doc.ChannelOrder.qboPaymentId : null

  if( paymentId && await isLive( 'Payment', paymentId ) )
    throw new Error( `${name} is gone, but its payment is still in QuickBooks - delete or void that too, or a new invoice would record it twice` )

  await sequelize.transaction( async transaction => {
    await doc.destroy( {transaction} )

    if( paymentId )
      await ChannelOrder.update( {qboPaymentId: null}, {where: {id: doc.channelOrderId, qboPaymentId: paymentId}, transaction} )
  } )

  return {type: doc.type, docNumber: doc.docNumber ?? doc.qboId}
}

// Unlinks a document linked by hand. A direct sale left with none goes with
// it, so that the next is made from the Order's lines as they are by then
// -> its Order's id, or null when no sale went.
async function forgetLinked( doc )
{
  return sequelize.transaction( async transaction => {
    const {channelOrderId} = doc

    await doc.destroy( {transaction} )

    if( doc.ChannelOrder.channel !== 'direct' || doc.ChannelOrder.qboPaymentId || await QuickBooksDoc.count( {where: {channelOrderId}, transaction} ) )
      return null

    const link = await ChannelOrderOrder.findOne( {where: {channelOrderId}, transaction} )

    if( !link )
      return null

    await ChannelOrderOrder.destroy( {where: {channelOrderId}, transaction} )
    await ChannelOrderLine.destroy( {where: {channelOrderId}, transaction} )
    await ChannelOrder.destroy( {where: {id: channelOrderId}, transaction} )

    return link.orderId
  } )
}

// Whether QuickBooks still has it, and not voided (which leaves it there,
// at $0, its memo starting "Voided", or "VOID:" when done by hand).
async function isLive( entity, id )
{
  const [found] = await byId( entity, [id] )

  return !!found && !isVoided( found )
}

export const isVoided = doc => Number( doc.TotalAmt ) === 0 && /^void(ed)?\b/i.test( doc.PrivateNote ?? '' )

async function byId( entity, ids )
{
  const all = []

  for( let i = 0; i < ids.length; i += BATCH )
  {
    const list = ids.slice( i, i + BATCH ).map( id => `'${id}'` ).join( ', ' )

    all.push( ...await qboQuery( entity, `SELECT * FROM ${entity} WHERE Id IN (${list}) MAXRESULTS ${BATCH}` ) )
  }

  return all
}
