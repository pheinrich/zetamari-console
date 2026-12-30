import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import Order from '@/db/models/Order'
import Person from '@/db/models/Person'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import { recordDirectSale } from '@/libs/directSales'
import { qboQuery } from '@/libs/quickbooks'
import { isVoided, linkInvoicesOfEstimates, qboDocUrl } from '@/libs/quickbooksDocs'
import { customerDisplayName, personName } from '@/utils/customerName'

// Linking a sale to a document that was made in QuickBooks itself, found
// there by its number. It only reads from QuickBooks. A target is
// {channelOrderId}, or {orderId} for an Order entered by hand with no sale
// behind it yet: linking records its direct sale (libs/directSales.js).

const TYPES = ['Invoice', 'Estimate', 'SalesReceipt']

// The documents with that number, of every type -> [{type, qboId,
// docNumber, customer, date, total, url, warnings}]. Throws an Error a
// person can read, as when there are none.
export async function findDocs( target, docNumber )
{
  const number = docNumber?.trim() ?? ''

  if( !/^[^'\\]{1,21}$/.test( number ) )
    throw new Error( number ? `"${number}" isn't a QuickBooks document number` : 'Enter the document\'s number' )

  const {sale, names} = await targetOf( target )
  const byType = await Promise.all( TYPES.map( async type => (await qboQuery( type, `SELECT * FROM ${type} WHERE DocNumber = '${number}'` )).filter( d => !isVoided( d ) ).map( d => ({type, d}) ) ) )
  const found = byType.flat()

  if( !found.length )
    throw new Error( `QuickBooks has no invoice, estimate or sales receipt ${number}` )

  return Promise.all( found.map( async ({type, d}) => ({
    type,
    qboId: d.Id,
    docNumber: d.DocNumber,
    customer: d.CustomerRef?.name ?? null,
    date: d.TxnDate ?? null,
    total: d.TotalAmt ?? null,
    url: qboDocUrl( type, d.Id ),
    warnings: [differentCustomer( d, sale, names ), ...await otherLinks( type, d.Id, sale?.id )].filter( Boolean ),
  }) ) )
}

// Links one of them -> {type, docNumber, channelOrderId, found}, found the
// invoices already made from it, if it's an estimate.
export async function linkDoc( target, type, qboId )
{
  if( !TYPES.includes( type ) || !/^\d+$/.test( qboId ) )
    throw new Error( 'No such document' )

  const {sale} = await targetOf( target )
  const [doc] = await qboQuery( type, `SELECT * FROM ${type} WHERE Id = '${qboId}'` )

  if( !doc || isVoided( doc ) )
    throw new Error( 'It\'s no longer in QuickBooks' )

  const docNumber = doc.DocNumber ?? null

  if( sale && await QuickBooksDoc.count( {where: {channelOrderId: sale.id, type, qboId}} ) )
    throw new Error( 'It\'s already linked to this order' )

  const channelOrderId = sale?.id ?? await recordDirectSale( Number( target.orderId ) )

  await QuickBooksDoc.create( {channelOrderId, type, qboId, docNumber, linkedByHand: true} )

  // Otherwise the daily check would find it
  const {found} = type === 'Estimate' ? await linkInvoicesOfEstimates( [channelOrderId] ).catch( () => ({found: []}) ) : {found: []}

  return {type, docNumber: docNumber ?? qboId, channelOrderId, found}
}

// -> {sale: the Channel Order, or null, names: what its customer may be
// called in QuickBooks}
async function targetOf( {channelOrderId = null, orderId = null} )
{
  if( channelOrderId )
  {
    const sale = await ChannelOrder.findByPk( channelOrderId, {include: [{model: Person, as: 'Customer'}]} )

    if( !sale || sale.status === 'dismissed' || sale.channel === 'quickbooks' )
      throw new Error( 'That sale can\'t be linked to a QuickBooks document' )

    return {sale, names: [...namesOf( sale.Customer ), sale.buyerCompany, sale.buyerName].filter( Boolean )}
  }

  const order = await Order.findByPk( orderId, {include: [{model: Person, as: 'Customer'}]} )

  if( !order )
    throw new Error( 'No such order' )

  return {sale: null, names: namesOf( order.Customer )}
}

const namesOf = person => person ? [customerDisplayName( person ), personName( person )].filter( Boolean ) : []

const key = name => (name ?? '').toLowerCase().replace( /[^\p{L}\p{N}]+/gu, ' ' ).trim()

function differentCustomer( doc, sale, names )
{
  const theirs = key( doc.CustomerRef?.name )

  if( (sale?.qboCustomerId && sale.qboCustomerId === doc.CustomerRef?.value) || names.some( n => key( n ) && ` ${theirs} `.includes( ` ${key( n )} ` ) ) )
    return null

  return `It's for ${doc.CustomerRef?.name ?? 'no customer'} in QuickBooks, but this order is for ${names[0] ?? 'no customer yet'}`
}

// One document can cover several sales, so this only warns
async function otherLinks( type, qboId, saleId )
{
  const docs = await QuickBooksDoc.findAll( {where: {type, qboId}, include: [{model: ChannelOrder, attributes: ['id', 'channel', 'externalOrderId']}]} )

  if( docs.some( d => d.channelOrderId === saleId ) )
    return ['It\'s already linked to this order']

  const links = await ChannelOrderOrder.findAll( {where: {channelOrderId: docs.map( d => d.channelOrderId )}} )

  return docs.map( d => {
    const orders = links.filter( l => l.channelOrderId === d.channelOrderId ).map( l => `Order #${l.orderId}` )

    return `It's already linked to ${orders.join( ', ' ) || `${d.ChannelOrder.channel} sale ${d.ChannelOrder.externalOrderId}`}`
  } )
}
