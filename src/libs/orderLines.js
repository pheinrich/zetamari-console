import { Op } from 'sequelize'

import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Piece from '@/db/models/Piece'
import Product from '@/db/models/Product'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import sequelize from '@/db/sequelize'
import { enrolledChannelOrderIds, makesPieces } from '@/libs/channelOrders/accept'
import { firstPhase, PHASE_ORDER } from '@/libs/pieceScheduling'
import { allocatedByProduct, freeUnpicked } from '@/libs/shipments'
import Shipment from '@/db/models/Shipment'
import { isSpecial } from '@/utils/specialSku'

// Changing an Order's lines after it exists: quantities, removing and
// adding products, splitting some of it off into a new Order, combining
// Orders, and deleting them. Each keeps an Order's Pieces in step with
// its lines - one Piece per unit of a production item (finished goods
// and kits - see makesPieces()), none for supplies and bases sold as-is.
// A product has one line per Order, except a Special SKU, whose lines are
// kept apart (utils/specialSku.js); Pieces and Shipments still go by
// product, so they follow the total of its lines.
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

// The Order's lines, oldest first: [{row, product, quantity}].
async function linesOf( orderId, transaction )
{
  const rows = await OrderProduct.findAll( {where: {orderId}, order: [['id', 'ASC']], transaction} )
  const products = rows.length ? await Product.findAll( {where: {id: rows.map( r => r.productId )}, attributes: ['id', 'sku', 'name', 'type'], transaction} ) : []
  const byId = new Map( products.map( p => [p.id, p] ) )

  return rows.map( row => ({row, product: byId.get( row.productId ), quantity: Number( row.quantity ?? 0 )}) )
}

async function lineOf( orderId, lineId, transaction )
{
  const line = (await linesOf( orderId, transaction )).find( l => l.row.id === Number( lineId ) )

  if( !line )
    throw new Error( 'That line isn\'t on this order any more' )

  return line
}

const sumOf = lines => lines.reduce( (n, l) => n + l.quantity, 0 )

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

// After a product's lines changed, brings its Shipments and Pieces in step
// with their new total: adds Pieces in their first phase or removes the least
// advanced ones. Going below what's on its Shipments takes the difference
// off their unpicked parts first; what's picked or packed has to stay.
async function syncProduct( orderId, product, transaction )
{
  const quantity = sumOf( (await linesOf( orderId, transaction )).filter( l => l.product.id === product.id ) )
  const shipping = (await allocatedByProduct( orderId, transaction )).get( product.id ) ?? 0

  await unship( orderId, product, shipping - quantity, transaction )

  const pieces = await Piece.findAll( {where: {orderId, productId: product.id}, transaction} )
  const wanted = makesPieces( product ) ? quantity : 0

  if( pieces.length > wanted )
  {
    const unclaimed = pieces.filter( p => !p.shipmentId ).sort( leastAdvancedFirst )

    await Piece.destroy( {where: {id: unclaimed.slice( 0, pieces.length - wanted ).map( p => p.id )}, transaction} )
  }
  else if( pieces.length < wanted )
    await Piece.bulkCreate( Array.from( {length: wanted - pieces.length}, () => ({orderId, productId: product.id, phase: firstPhase( product )}) ), {transaction} )
}

// Puts one more of a product on the Order, with `description`.
export async function addOrderUnit( orderId, product, description, transaction )
{
  await lockOrder( orderId, transaction )

  const existing = isSpecial( product ) ? null : (await linesOf( orderId, transaction )).find( l => l.product.id === product.id )

  if( existing )
    await existing.row.update( {quantity: existing.quantity + 1, description: joinDescriptions( [existing.row.description, description] )}, {transaction} )
  else
    await OrderProduct.create( {orderId, productId: product.id, quantity: 1, description}, {transaction} )

  await syncProduct( orderId, product, transaction )
}

// Takes one of a product off the Order (the line described `description`,
// if there is one), leaving an Order with no lines when it was the last.
// Its Piece goes too, unless work on it has started: then it's kept, for
// Order `giveTo` (in place of one there not as far along) or else on a new
// Order with no customer, to finish for stock. -> the Order it went to, or
// null.
export async function removeOrderUnit( orderId, product, {description = null, giveTo = null} = {}, transaction )
{
  const order = await lockOrder( orderId, transaction )
  const lines = (await linesOf( orderId, transaction )).filter( l => l.product.id === product.id )
  const line = lines.find( l => l.row.description === description ) ?? lines.at( -1 )

  if( !line )
    return null

  if( line.quantity > 1 )
    await line.row.update( {quantity: line.quantity - 1}, {transaction} )
  else
    await line.row.destroy( {transaction} )

  const left = Math.max( 0, sumOf( lines ) - 1 )

  await unship( orderId, product, ((await allocatedByProduct( orderId, transaction )).get( product.id ) ?? 0) - left, transaction )

  const pieces = await Piece.findAll( {where: {orderId, productId: product.id}, transaction} )
  const spare = pieces.length > left ? pieces.filter( p => !p.shipmentId ).sort( leastAdvancedFirst )[0] : null
  let keptOn = null

  if( spare && spare.phase !== firstPhase( product ) )
  {
    if( giveTo )
    {
      await lockOrder( giveTo, transaction )

      const theirs = (await Piece.findAll( {where: {orderId: giveTo, productId: product.id, shipmentId: null}, transaction} )).sort( leastAdvancedFirst )[0]

      if( !theirs || PHASE_ORDER.indexOf( theirs.phase ) >= PHASE_ORDER.indexOf( spare.phase ) )
        throw new Error( `Order #${giveTo} no longer needs a ${what( product )}` )

      if( theirs.phase !== firstPhase( product ) )
        throw new Error( `Work has started on Order #${giveTo}'s own ${what( product )}` )

      await theirs.destroy( {transaction} )
      keptOn = Number( giveTo )
    }
    else
    {
      const stock = await Order.create( {promisedDate: order.promisedDate, promisedDateOrigin: order.promisedDateOrigin}, {transaction} )

      await OrderProduct.create( {orderId: stock.id, productId: product.id, quantity: 1, description: ['For stock', description && `was for ${description}`].filter( Boolean ).join( ' - ' )}, {transaction} )
      keptOn = stock.id
    }

    await spare.update( {orderId: keptOn}, {transaction} )
  }

  await syncProduct( orderId, product, transaction )

  return keptOn
}

export async function setOrderLineQuantity( orderId, lineId, quantity )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const {row, product} = await lineOf( orderId, lineId, transaction )

    await row.update( {quantity: checkQuantity( product, quantity )}, {transaction} )
    await syncProduct( orderId, product, transaction )
  } )
}

// Sets what a line's description says (blank clears it).
export async function setOrderLineDescription( orderId, lineId, description )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const {row} = await lineOf( orderId, lineId, transaction )
    const text = typeof description === 'string' ? description.trim() : ''

    await row.update( {description: text || null}, {transaction} )
  } )
}

export async function removeOrderLines( orderId, lineIds )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const ids = new Set( lineIds.map( Number ) )
    const removing = (await linesOf( orderId, transaction )).filter( l => ids.has( l.row.id ) )
    const products = new Map( removing.map( l => [l.product.id, l.product] ) )

    await OrderProduct.destroy( {where: {orderId, id: removing.map( l => l.row.id )}, transaction} )

    for( const product of products.values() )
      await syncProduct( orderId, product, transaction )
  } )
}

// Adds a product, or more of one already on the Order - but always a new
// line for a Special SKU.
export async function addOrderLine( orderId, productId, quantity )
{
  return sequelize.transaction( async transaction => {
    await lockOrder( orderId, transaction )

    const product = await Product.findByPk( productId, {transaction} )

    if( !product )
      throw new Error( 'Choose a product' )

    const adding = checkQuantity( product, quantity )
    const existing = isSpecial( product ) ? null : (await linesOf( orderId, transaction )).find( l => l.product.id === product.id )

    if( existing )
      await existing.row.update( {quantity: existing.quantity + adding}, {transaction} )
    else
      await OrderProduct.create( {orderId, productId: product.id, quantity: adding}, {transaction} )

    await syncProduct( orderId, product, transaction )
  } )
}

// Moves `moves` ([{lineId, quantity}]) to a new Order with the same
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
    const units = sumOf( lines )

    if( units <= 1 )
      throw new Error( 'An order of a single item can\'t be split' )

    const moving = (moves ?? [])
      .map( m => ({line: lines.find( l => l.row.id === Number( m.lineId ) ), quantity: Number( m.quantity )}) )
      .filter( m => m.quantity > 0 )

    const movingByProduct = new Map()   // product id -> {product, quantity}, over all its lines

    for( const {line, quantity} of moving )
    {
      if( !line )
        throw new Error( 'That line isn\'t on this order any more' )

      checkQuantity( line.product, quantity )

      if( quantity > line.quantity )
        throw new Error( `${what( line.product )}: only ${line.quantity} on this order` )

      const total = movingByProduct.get( line.product.id ) ?? {product: line.product, quantity: 0}

      total.quantity += quantity
      movingByProduct.set( line.product.id, total )
    }

    // What isn't free comes off its Shipments' unpicked parts first
    for( const {product, quantity} of movingByProduct.values() )
    {
      const onOrder = sumOf( lines.filter( l => l.product.id === product.id ) )

      await unship( orderId, product, quantity - (onOrder - (allocated.get( product.id ) ?? 0)), transaction )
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
      if( line.quantity - quantity > 0 )
        await line.row.update( {quantity: line.quantity - quantity}, {transaction} )
      else
        await line.row.destroy( {transaction} )

      await OrderProduct.create( {orderId: created.id, productId: line.product.id, quantity, description: line.row.description}, {transaction} )
    }

    for( const {product, quantity} of movingByProduct.values() )
    {
      if( makesPieces( product ) )
      {
        const pieces = await Piece.findAll( {where: {orderId, productId: product.id, shipmentId: null}, transaction} )
        const taking = pieces.sort( mostAdvancedFirst ).slice( 0, quantity ).map( p => p.id )

        await Piece.update( {orderId: created.id}, {where: {id: taking}, transaction} )

        // An Order whose Pieces had drifted short of its quantity gets the rest new
        if( taking.length < quantity )
          await Piece.bulkCreate( Array.from( {length: quantity - taking.length}, () => ({orderId: created.id, productId: product.id, phase: firstPhase( product )}) ), {transaction} )
      }
    }

    // Class seats whose substrates moved go with them
    for( const {product} of movingByProduct.values() )
    {
      const seats = await LiveClassAttendee.findAll( {where: {orderId, substrateId: product.id}, order: [['id', 'ASC']], transaction} )
      const staying = sumOf( (await linesOf( orderId, transaction )).filter( l => l.product.id === product.id ) )

      for( const seat of seats.slice( staying ) )
        await seat.update( {orderId: created.id}, {transaction} )
    }

    const links = await ChannelOrderOrder.findAll( {where: {orderId}, transaction} )

    await ChannelOrderOrder.bulkCreate( links.map( l => ({channelOrderId: l.channelOrderId, orderId: created.id}) ), {transaction} )

    return created.id
  } )
}

// Merges Orders of one customer into the oldest (lowest id): its lines
// summed per product (a Special SKU's kept apart), every Piece, Shipment and Channel Order moved to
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

    // Lines: onto the survivor, summed per product across all of them with
    // their descriptions joined - except a Special SKU's, kept as they are
    const totals = new Map()   // product id -> {row, quantity, descriptions}, all put in `row`
    const merged = []   // ids of the rows summed into another

    for( const order of orders )
      for( const {row, product, quantity} of await linesOf( order.id, transaction ) )
      {
        const total = isSpecial( product ) ? null : totals.get( product.id )

        if( total )
        {
          total.quantity += quantity
          total.descriptions.push( row.description )
          merged.push( row.id )
        }
        else if( !isSpecial( product ) )
          totals.set( product.id, {row, quantity, descriptions: [row.description]} )
      }

    for( const {row, quantity, descriptions} of totals.values() )
      await row.update( {quantity, description: joinDescriptions( descriptions )}, {transaction} )

    if( merged.length )
      await OrderProduct.destroy( {where: {id: merged}, transaction} )

    await OrderProduct.update( {orderId: survivor.id}, {where: {orderId: otherIds}, transaction} )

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

    await LiveClassAttendee.update( {orderId: survivor.id}, {where: {orderId: otherIds}, transaction} )
    await Order.destroy( {where: {id: otherIds}, transaction} )

    return survivor.id
  } )
}

// Deletes Orders with their lines and Pieces. A Channel Order left with
// no Order (and no class seats enrolled from it) goes back to review
// ('new'); a direct sale left so is deleted, or dismissed once it has a
// QuickBooks document (libs/directSales.js). In transaction `outer`, if given.
export async function deleteOrders( orderIds, outer = null )
{
  const ids = [...new Set( (orderIds ?? []).map( Number ) )]

  if( !ids.length )
    return

  const run = async transaction => {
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
      const direct = orphaned.length ? await ChannelOrder.findAll( {where: {id: orphaned, channel: 'direct'}, attributes: ['id'], include: [{model: QuickBooksDoc, as: 'QboDocs', attributes: ['id']}], transaction} ) : []
      const directIds = new Set( direct.map( d => d.id ) )
      const unbilled = direct.filter( d => !d.QboDocs.length ).map( d => d.id )
      const billed = direct.filter( d => d.QboDocs.length ).map( d => d.id )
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
  }

  return outer ? run( outer ) : sequelize.transaction( run )
}
