import { Op } from 'sequelize'

import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Piece from '@/db/models/Piece'
import Product from '@/db/models/Product'
import sequelize from '@/db/sequelize'
import { enrolledChannelOrderIds, makesPieces } from '@/libs/channelOrders/accept'
import { PHASE_ORDER } from '@/libs/pieceScheduling'
import { allocatedByProduct, freeUnpicked } from '@/libs/shipments'
import Shipment from '@/db/models/Shipment'

// Changing an Order's lines after it exists: quantities, removing and
// adding products, splitting some of it off into a new Order, combining
// Orders, and deleting them. Each keeps an Order's Pieces in step with
// its lines - one Piece per unit of a production item (finished goods
// and kits - see makesPieces()), none for supplies and bases sold as-is.
// Each runs in its own transaction and throws an Error a person can read.

// How far along a Piece is, whichever sequence (kit or finished) its product follows
const leastAdvancedFirst = (a, b) => PHASE_ORDER.indexOf( a.phase ) - PHASE_ORDER.indexOf( b.phase ) || b.id - a.id
const mostAdvancedFirst = (a, b) => -leastAdvancedFirst( a, b )

const what = product => product?.sku || product?.name || `Product #${product?.id}`

// A line's quantity, checked: positive, and whole for a production item.
function checkQuantity( product, quantity, {allowZero = false} = {} )
{
  const n = Number( quantity )

  if( !Number.isFinite( n ) || n < 0 || (!allowZero && n === 0) )
    throw new Error( `${what( product )}: quantity must be greater than 0` )

  if( makesPieces( product ) && !Number.isInteger( n ) )
    throw new Error( `${what( product )}: a production item needs a whole-number quantity` )

  return n
}

async function lockOrder( id, transaction )
{
  const order = await Order.findByPk( id, {transaction, lock: transaction.LOCK.UPDATE} )

  if( !order )
    throw new Error( `No such order #${id}` )

  return order
}

// Line descriptions merged into one: the distinct non-blank ones, a line
// each; null if none.
export function joinDescriptions( descriptions )
{
  const distinct = [...new Set( descriptions.map( d => d?.trim() ).filter( Boolean ) )]

  return distinct.length ? distinct.join( '\n' ) : null
}

// The Order's lines as {product, quantity, description}, one per product
// (duplicate rows - possible from hand entry - are summed, their
// descriptions joined).
async function linesOf( orderId, transaction )
{
  const rows = await OrderProduct.findAll( {where: {orderId}, transaction} )
  const products = rows.length ? await Product.findAll( {where: {id: rows.map( r => r.productId )}, attributes: ['id', 'sku', 'name', 'type'], transaction} ) : []
  const byId = new Map( products.map( p => [p.id, p] ) )
  const lines = new Map()

  for( const row of rows )
  {
    const line = lines.get( row.productId ) ?? {product: byId.get( row.productId ), quantity: 0, description: null}

    line.quantity += Number( row.quantity ?? 0 )
    line.description = joinDescriptions( [line.description, row.description] )
    lines.set( row.productId, line )
  }

  return lines
}

async function lineDescription( orderId, productId, transaction )
{
  const rows = await OrderProduct.findAll( {where: {orderId, productId}, attributes: ['description'], transaction} )

  return joinDescriptions( rows.map( r => r.description ) )
}

// Makes room for `amount` more of a product to be off the Order's
// Shipments, taking it off their unpicked, unpacked lines (freeUnpicked())
// - or throws, saying how much is picked or packed and so has to stay.
async function unship( orderId, product, amount, transaction )
{
  if( amount <= 0 )
    return

  const freed = await freeUnpicked( orderId, product.id, amount, transaction )

  if( freed < amount )
  {
    const held = (await allocatedByProduct( orderId, transaction )).get( product.id ) ?? 0

    throw new Error( `${what( product )}: ${held} ${held === 1 ? 'is' : 'are'} picked or packed on shipments - un-pick ${held === 1 ? 'it' : 'them'} (undoing Packing first) to change that` )
  }
}

// Sets one product's quantity on an Order (0 removes the line), adding
// Design-phase Pieces or removing the least advanced ones to match. Going
// below what's on its Shipments takes the difference off their unpicked
// parts first; what's picked or packed has to stay.
async function setLine( orderId, product, quantity, transaction )
{
  const shipping = (await allocatedByProduct( orderId, transaction )).get( product.id ) ?? 0

  await unship( orderId, product, shipping - quantity, transaction )

  const description = await lineDescription( orderId, product.id, transaction )

  await OrderProduct.destroy( {where: {orderId, productId: product.id}, transaction} )

  if( quantity > 0 )
    await OrderProduct.create( {orderId, productId: product.id, quantity, description}, {transaction} )

  const pieces = await Piece.findAll( {where: {orderId, productId: product.id}, transaction} )
  const wanted = makesPieces( product ) ? quantity : 0

  if( pieces.length > wanted )
  {
    const unclaimed = pieces.filter( p => !p.shipmentId ).sort( leastAdvancedFirst )

    await Piece.destroy( {where: {id: unclaimed.slice( 0, pieces.length - wanted ).map( p => p.id )}, transaction} )
  }
  else if( pieces.length < wanted )
    await Piece.bulkCreate( Array.from( {length: wanted - pieces.length}, () => ({orderId, productId: product.id, phase: 'Design'}) ), {transaction} )
}

export async function setOrderLineQuantity( orderId, productId, quantity )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const product = await Product.findByPk( productId, {transaction} )

    await setLine( orderId, product, checkQuantity( product, quantity ), transaction )
  } )
}

// Sets what a line's description says (blank clears it).
export async function setOrderLineDescription( orderId, productId, description )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const text = typeof description === 'string' ? description.trim() : ''
    const [count] = await OrderProduct.update( {description: text || null}, {where: {orderId, productId}, transaction} )

    if( !count )
      throw new Error( 'That product isn\'t on this order' )
  } )
}

export async function removeOrderLines( orderId, productIds )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const allocated = await allocatedByProduct( orderId, transaction )

    for( const id of productIds )
      if( allocated.get( Number( id ) ) )
        await unship( orderId, await Product.findByPk( id, {transaction} ) ?? {id: Number( id )}, allocated.get( Number( id ) ), transaction )

    await OrderProduct.destroy( {where: {orderId, productId: productIds}, transaction} )
    await Piece.destroy( {where: {orderId, productId: productIds}, transaction} )
  } )
}

// Adds a product, or more of one already on the Order.
export async function addOrderLine( orderId, productId, quantity )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const product = await Product.findByPk( productId, {transaction} )

    if( !product )
      throw new Error( 'Choose a product' )

    const existing = (await linesOf( orderId, transaction )).get( product.id )?.quantity ?? 0

    await setLine( orderId, product, existing + checkQuantity( product, quantity ), transaction )
  } )
}

// Moves `moves` ([{productId, quantity}]) to a new Order with the same
// customer, dates and Channel Orders. Moved production items take their
// most advanced Pieces along (what's nearly done ships first). Something
// must move and something must stay, so an Order of a single unit can't
// be split. -> the new Order's id.
export async function splitOrder( orderId, moves )
{
  return sequelize.transaction( async transaction => {
    const order = await lockOrder( orderId, transaction )
    const lines = await linesOf( orderId, transaction )
    const allocated = await allocatedByProduct( orderId, transaction )
    const units = [...lines.values()].reduce( (n, l) => n + l.quantity, 0 )

    if( units <= 1 )
      throw new Error( 'An order of a single item can\'t be split' )

    const moving = (moves ?? [])
      .map( m => ({line: lines.get( Number( m.productId ) ), quantity: Number( m.quantity )}) )
      .filter( m => m.quantity > 0 )

    for( const {line, quantity} of moving )
    {
      if( !line )
        throw new Error( 'That product isn\'t on this order' )

      checkQuantity( line.product, quantity )

      if( quantity > line.quantity )
        throw new Error( `${what( line.product )}: only ${line.quantity} on this order` )

      // What isn't free comes off its Shipments' unpicked parts first
      await unship( orderId, line.product, quantity - (line.quantity - (allocated.get( line.product.id ) ?? 0)), transaction )
    }

    const moved = moving.reduce( (n, m) => n + m.quantity, 0 )

    if( !moved )
      throw new Error( 'Choose something to move to the new order' )

    if( moved >= units )
      throw new Error( 'Leave something on this order - splitting off everything would just move it' )

    const created = await Order.create( {
      customerId: order.customerId,
      userId: order.userId,
      createdOn: order.createdOn,
      promisedDate: order.promisedDate,
      promisedDateOrigin: order.promisedDateOrigin,
      groutingDayId: order.groutingDayId,
    }, {transaction} )

    for( const {line, quantity} of moving )
    {
      const {product} = line

      await OrderProduct.destroy( {where: {orderId, productId: product.id}, transaction} )

      if( line.quantity - quantity > 0 )
        await OrderProduct.create( {orderId, productId: product.id, quantity: line.quantity - quantity, description: line.description}, {transaction} )

      await OrderProduct.create( {orderId: created.id, productId: product.id, quantity, description: line.description}, {transaction} )

      if( makesPieces( product ) )
      {
        const pieces = await Piece.findAll( {where: {orderId, productId: product.id, shipmentId: null}, transaction} )
        const taking = pieces.sort( mostAdvancedFirst ).slice( 0, quantity ).map( p => p.id )

        await Piece.update( {orderId: created.id}, {where: {id: taking}, transaction} )

        // An Order whose Pieces had drifted short of its quantity gets the rest new
        if( taking.length < quantity )
          await Piece.bulkCreate( Array.from( {length: quantity - taking.length}, () => ({orderId: created.id, productId: product.id, phase: 'Design'}) ), {transaction} )
      }
    }

    const links = await ChannelOrderOrder.findAll( {where: {orderId}, transaction} )

    await ChannelOrderOrder.bulkCreate( links.map( l => ({channelOrderId: l.channelOrderId, orderId: created.id}) ), {transaction} )

    return created.id
  } )
}

// Merges Orders of one customer into the oldest (lowest id): its lines
// summed per product, every Piece, Shipment and Channel Order moved to
// it; the earliest order date and earliest promised date kept. The
// others are deleted. -> the surviving Order's id.
export async function combineOrders( orderIds )
{
  const ids = [...new Set( (orderIds ?? []).map( Number ) )].sort( (a, b) => a - b )

  if( ids.length < 2 )
    throw new Error( 'Choose at least two orders to combine' )

  return sequelize.transaction( async transaction => {
    const orders = await Order.findAll( {where: {id: ids}, order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE} )

    if( orders.length !== ids.length )
      throw new Error( 'Some of those orders no longer exist' )

    if( new Set( orders.map( o => o.customerId ) ).size > 1 )
      throw new Error( 'Only orders for the same customer can be combined' )

    const shipped = [...new Set( (await Shipment.findAll( {where: {orderId: ids, handedOffAt: {[Op.ne]: null}}, transaction} )).map( s => s.orderId ) )]

    if( shipped.length )
      throw new Error( `Order ${shipped.map( id => `#${id}` ).join( ', ' )} has already shipped, at least in part` )

    const [survivor, ...others] = orders
    const otherIds = others.map( o => o.id )

    // Lines: sum per product across all of them, onto the survivor, their descriptions joined
    const totals = new Map()

    for( const order of orders )
      for( const [productId, line] of await linesOf( order.id, transaction ) )
      {
        const total = totals.get( productId ) ?? {quantity: 0, description: null}

        totals.set( productId, {quantity: total.quantity + line.quantity, description: joinDescriptions( [total.description, line.description] )} )
      }

    await OrderProduct.destroy( {where: {orderId: ids}, transaction} )
    await OrderProduct.bulkCreate( [...totals].map( ([productId, {quantity, description}]) => ({orderId: survivor.id, productId, quantity, description}) ), {transaction} )

    await Piece.update( {orderId: survivor.id}, {where: {orderId: otherIds}, transaction} )
    await sequelize.query( 'UPDATE Shipments SET orderId = ? WHERE orderId IN (?)', {replacements: [survivor.id, otherIds], transaction} )

    // Channel Orders: each linked once to the survivor
    const links = await ChannelOrderOrder.findAll( {where: {orderId: ids}, transaction} )
    const channelOrderIds = [...new Set( links.map( l => l.channelOrderId ) )]

    await ChannelOrderOrder.destroy( {where: {orderId: ids}, transaction} )
    await ChannelOrderOrder.bulkCreate( channelOrderIds.map( channelOrderId => ({channelOrderId, orderId: survivor.id}) ), {transaction} )

    const earliest = key => orders.map( o => o[key] ).filter( Boolean ).sort()[0] ?? null
    const promised = orders.filter( o => o.promisedDate ).sort( (a, b) => a.promisedDate.localeCompare( b.promisedDate ) )[0]

    await survivor.update( {
      createdOn: earliest( 'createdOn' ),
      promisedDate: promised?.promisedDate ?? null,
      promisedDateOrigin: promised?.promisedDateOrigin ?? null,
      groutingDayId: survivor.groutingDayId ?? others.find( o => o.groutingDayId )?.groutingDayId ?? null,
      scheduleStale: true,
    }, {transaction} )

    await Order.destroy( {where: {id: otherIds}, transaction} )

    return survivor.id
  } )
}

// Deletes Orders with their lines and Pieces. A Channel Order left with
// no Order (and no class seats enrolled from it) goes back to review
// ('new'); a direct sale left so is deleted, or dismissed once it has a
// QuickBooks document (libs/directSales.js).
export async function deleteOrders( orderIds )
{
  const ids = [...new Set( (orderIds ?? []).map( Number ) )]

  if( !ids.length )
    return

  return sequelize.transaction( async transaction => {
    const links = await ChannelOrderOrder.findAll( {where: {orderId: ids}, transaction} )
    const channelOrderIds = [...new Set( links.map( l => l.channelOrderId ) )]

    await Piece.destroy( {where: {orderId: ids}, transaction} )
    await Shipment.destroy( {where: {orderId: ids}, transaction} )   // and their lines, by cascade
    await OrderProduct.destroy( {where: {orderId: ids}, transaction} )
    await ChannelOrderOrder.destroy( {where: {orderId: ids}, transaction} )
    await Order.destroy( {where: {id: ids}, transaction} )

    if( channelOrderIds.length )
    {
      const stillLinked = new Set( (await ChannelOrderOrder.findAll( {where: {channelOrderId: channelOrderIds}, transaction} )).map( l => l.channelOrderId ) )
      const enrolled = await enrolledChannelOrderIds( channelOrderIds, transaction )   // its class seats still stand
      const orphaned = channelOrderIds.filter( id => !stillLinked.has( id ) && !enrolled.has( id ) )

      // A direct sale has no channel's order to review again: it goes,
      // unless it has started a QuickBooks document, whose link it keeps
      const direct = orphaned.length ? await ChannelOrder.findAll( {where: {id: orphaned, channel: 'direct'}, attributes: ['id', 'qboDocId'], transaction} ) : []
      const directIds = new Set( direct.map( d => d.id ) )
      const unbilled = direct.filter( d => !d.qboDocId ).map( d => d.id )
      const billed = direct.filter( d => d.qboDocId ).map( d => d.id )
      const toReview = orphaned.filter( id => !directIds.has( id ) )

      if( unbilled.length )
      {
        await ChannelOrderLine.destroy( {where: {channelOrderId: unbilled}, transaction} )
        await ChannelOrder.destroy( {where: {id: unbilled}, transaction} )
      }

      if( billed.length )
        await ChannelOrder.update( {status: 'dismissed', notes: 'Its Order was deleted'}, {where: {id: billed}, transaction} )

      if( toReview.length )
        await ChannelOrder.update( {status: 'new'}, {where: {id: toReview, status: 'accepted'}, transaction} )
    }
  } )
}

