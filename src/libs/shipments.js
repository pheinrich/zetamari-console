import { Op } from 'sequelize'

import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import StockItem from '@/db/models/StockItem'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Address from '@/db/models/Address'
import Person from '@/db/models/Person'
import Piece from '@/db/models/Piece'
import Product from '@/db/models/Product'
import Shipment, { ShipmentLine } from '@/db/models/Shipment'
import sequelize from '@/db/sequelize'
import { makesPieces } from '@/libs/channelOrders/accept'
import { PHASE_ORDER } from '@/libs/pieceScheduling'
import { adjustStock } from '@/libs/stock'
import { SHIPMENT_STEPS, TRANSPORT_MODES, carrierOf, lastDoneAt, whyNotMark } from '@/utils/shipments'

// Shipments: an Order's physical hand-offs - see CONTEXT.md's Shipment
// entry and docs/adr/0009. The rules kept here:
//
// - A Shipment carries some of its Order's products, never more of one
//   than the Order has left that isn't on another Shipment.
// - A built product (makesPieces()) ships as Pieces: the Shipment claims
//   that many of the Order's unclaimed Pieces, most advanced first, and
//   no more of them can be picked than are Ready. Any other product, when
//   its Stock is tracked, can't be picked beyond what's on hand.
// - Picking is done line by line (ShipmentLine.picked): each change takes
//   that much out of Stock (where tracked), or puts it back. Picking is
//   done - pickedAt set - exactly while every line is fully picked.
// - A new Shipment carries everything its Order has left; what's picked
//   decides what ships. Packing it trims it to what was picked - the
//   rest goes back to being unshipped (its Pieces unclaimed), left for
//   another Shipment. It can only be deleted until it's packed; whatever
//   was picked goes back into Stock.
//
// Each runs in a transaction and throws an Error a person can read.

const what = product => product?.sku || product?.name || `Product #${product?.id}`

const mostAdvancedFirst = (a, b) => PHASE_ORDER.indexOf( b.phase ) - PHASE_ORDER.indexOf( a.phase ) || a.id - b.id

const blank = value => (typeof value === 'string' ? value.trim() : value) || null

async function lockShipment( id, transaction )
{
  const shipment = await Shipment.findByPk( id, {transaction, lock: transaction.LOCK.UPDATE} )

  if( !shipment )
    throw new Error( 'That shipment no longer exists' )

  return shipment
}

// The Order's lines, productId -> {product, quantity} (duplicate rows summed).
async function orderLines( orderId, transaction )
{
  const rows = await OrderProduct.findAll( {where: {orderId}, transaction} )
  const products = rows.length ? await Product.findAll( {where: {id: rows.map( r => r.productId )}, transaction} ) : []
  const byId = new Map( products.map( p => [p.id, p] ) )
  const lines = new Map()

  for( const row of rows )
  {
    const line = lines.get( row.productId ) ?? {product: byId.get( row.productId ), quantity: 0}

    line.quantity += Number( row.quantity ?? 0 )
    lines.set( row.productId, line )
  }

  return lines
}

// How much of each product is already on the Order's Shipments,
// productId -> quantity.
export async function allocatedByProduct( orderId, transaction )
{
  const rows = await ShipmentLine.findAll( {
    include: {model: Shipment, where: {orderId}, attributes: []},
    attributes: ['productId', 'quantity'],
    transaction,
  } )

  const allocated = new Map()

  for( const row of rows )
    allocated.set( row.productId, (allocated.get( row.productId ) ?? 0) + Number( row.quantity ) )

  return allocated
}

// `requested` ([{productId, quantity}]) checked against the Order:
// each on it, positive, whole for a built product, and no more than is
// left off other Shipments. -> [{product, quantity}] (zeros dropped).
async function checkLines( orderId, requested, transaction )
{
  const lines = await orderLines( orderId, transaction )
  const allocated = await allocatedByProduct( orderId, transaction )
  const checked = []

  for( const r of requested ?? [] )
  {
    const quantity = Number( r.quantity )
    const line = lines.get( Number( r.productId ) )

    if( !quantity )
      continue

    if( !line )
      throw new Error( 'That product isn\'t on this order' )

    if( !Number.isFinite( quantity ) || quantity < 0 )
      throw new Error( `${what( line.product )}: quantity must be greater than 0` )

    if( makesPieces( line.product ) && !Number.isInteger( quantity ) )
      throw new Error( `${what( line.product )}: a production item ships in whole units` )

    const left = line.quantity - (allocated.get( line.product.id ) ?? 0)

    if( quantity > left )
      throw new Error( `${what( line.product )}: only ${left} left to ship` )

    checked.push( {product: line.product, quantity} )
  }

  if( !checked.length )
    throw new Error( 'Choose something to ship' )

  return checked
}

// Everything the Order has left off its Shipments, as checkLines() takes
// it - a built product no more than its unclaimed Pieces.
async function everythingLeft( orderId, transaction )
{
  const lines = await orderLines( orderId, transaction )
  const allocated = await allocatedByProduct( orderId, transaction )
  const left = []

  for( const {product, quantity} of lines.values() )
  {
    let n = quantity - (allocated.get( product.id ) ?? 0)

    if( makesPieces( product ) )
      n = Math.min( Math.floor( n ), await Piece.count( {where: {orderId, productId: product.id, shipmentId: null}, transaction} ) )

    if( n > 0 )
      left.push( {productId: product.id, quantity: n} )
  }

  if( !left.length )
    throw new Error( 'Nothing is left to ship on this order' )

  return left
}

// Stores the lines, claiming Pieces for the built products.
async function addLines( shipment, lines, transaction )
{
  for( const {product, quantity} of lines )
  {
    await ShipmentLine.create( {shipmentId: shipment.id, productId: product.id, quantity}, {transaction} )

    if( !makesPieces( product ) )
      continue

    const pieces = await Piece.findAll( {where: {orderId: shipment.orderId, productId: product.id, shipmentId: null}, transaction} )

    if( pieces.length < quantity )
      throw new Error( `${what( product )}: only ${pieces.length} unclaimed pieces on this order` )

    const claiming = pieces.sort( mostAdvancedFirst ).slice( 0, quantity ).map( p => p.id )

    await Piece.update( {shipmentId: shipment.id}, {where: {id: claiming}, transaction} )
  }
}

async function releaseLines( shipment, transaction )
{
  await Piece.update( {shipmentId: null}, {where: {shipmentId: shipment.id}, transaction} )
  await ShipmentLine.destroy( {where: {shipmentId: shipment.id}, transaction} )
}

// The editable details, checked: only the keys present in `fields`.
function details( fields )
{
  const out = {}

  if( 'transportMode' in fields )
  {
    const mode = blank( fields.transportMode )

    if( mode && !TRANSPORT_MODES.includes( mode ) )
      throw new Error( `Unknown transport mode "${mode}"` )

    out.transportMode = mode
  }

  for( const key of ['carrier', 'service', 'tracking', 'notes'] )
    if( key in fields )
      out[key] = blank( fields[key] )

  if( 'shipTo' in fields )
  {
    const shipTo = fields.shipTo && Object.fromEntries( Object.entries( fields.shipTo ).map( ([k, v]) => [k, blank( v )] ) )

    out.shipTo = shipTo && Object.values( shipTo ).some( Boolean ) ? shipTo : null
  }

  return out
}

// A new Shipment's starting details: the ship-to and shipping method of
// a Channel Order it came from, else the customer's address - and, when
// that names a carrier, carrier pickup as the transport mode. A class
// seat's substrate is handed over at the class: will call.
async function defaults( order, transaction )
{
  const links = await ChannelOrderOrder.findAll( {where: {orderId: order.id}, transaction} )

  const channelOrders = links.length
    ? await ChannelOrder.findAll( {where: {id: links.map( l => l.channelOrderId )}, order: [['id', 'ASC']], transaction} )
    : []

  const method = channelOrders.map( c => c.shippingMethod ).find( Boolean ) ?? null
  const shipTo = channelOrders.map( c => c.shipTo ).find( Boolean )

  const carrier = carrierOf( method )
  const forClass = !carrier && await LiveClassAttendee.count( {where: {orderId: order.id}, transaction} )
  const travel = {service: method, carrier, transportMode: carrier ? 'carrier pickup' : forClass ? 'will call' : null}

  if( shipTo )
    return {shipTo, ...travel}

  const customer = order.customerId ? await Person.findByPk( order.customerId, {include: [Address], transaction} ) : null
  const home = customer?.Address

  const address = customer && {
    name: [customer.firstName, customer.lastName].filter( Boolean ).join( ' ' ) || null,
    company: customer.company,
    street1: home?.street1 ?? null,
    street2: home?.street2 ?? null,
    city: home?.city ?? null,
    state: home?.state ?? null,
    postalCode: home?.postalCode ?? null,
    country: home?.country ?? null,
    phone: customer.phone,
    email: customer.email,
  }

  return {shipTo: address && [address.street1, address.city].some( Boolean ) ? address : null, ...travel}
}

// `fields`: {lines: [{productId, quantity}], transportMode, carrier,
// service, tracking, shipTo, notes} - without lines it carries everything
// the Order has left; details left out are filled from defaults().
// -> the new Shipment's id.
export async function createShipment( orderId, fields )
{
  return sequelize.transaction( async transaction => {
    const order = await Order.findByPk( orderId, {transaction, lock: transaction.LOCK.UPDATE} )

    if( !order )
      throw new Error( `No such order #${orderId}` )

    const {lines: requested, ...rest} = fields
    const lines = await checkLines( order.id, requested ?? await everythingLeft( order.id, transaction ), transaction )

    const shipment = await Shipment.create( {
      orderId: order.id,
      ...await defaults( order, transaction ),
      ...details( rest ),
      createdOn: new Date(),
    }, {transaction} )

    await addLines( shipment, lines, transaction )

    return shipment.id
  } )
}

// Sets pickedAt exactly while every line is fully picked.
async function syncPicked( shipment, transaction )
{
  const lines = await ShipmentLine.findAll( {where: {shipmentId: shipment.id}, transaction} )
  const done = lines.length > 0 && lines.every( l => Number( l.picked ) >= Number( l.quantity ) )

  if( done && !shipment.pickedAt )
    await shipment.update( {pickedAt: new Date()}, {transaction} )
  else if( !done && shipment.pickedAt )
    await shipment.update( {pickedAt: null}, {transaction} )
}

// How many of a built line's claimed Pieces are Ready.
async function readyPieces( shipmentId, productId, transaction )
{
  return Piece.count( {where: {shipmentId, productId, phase: 'Ready'}, transaction} )
}

// Changes a Shipment's details (not its products - picking decides those).
export async function updateShipment( id, fields )
{
  return sequelize.transaction( async transaction => {
    const shipment = await lockShipment( id, transaction )

    await shipment.update( details( fields ), {transaction} )
  } )
}

// Trims a Shipment being packed to what was picked: a partly picked line
// drops to its picked count (a built one keeping its Ready Pieces), an
// unpicked one goes - either way the rest is unshipped again, its Pieces
// unclaimed.
async function trimToPicked( shipment, lines, transaction )
{
  for( const line of lines )
  {
    const picked = Number( line.picked )

    if( picked >= Number( line.quantity ) )
      continue

    if( makesPieces( line.Product ) )
    {
      const claimed = await Piece.findAll( {where: {shipmentId: shipment.id, productId: line.productId}, transaction} )
      const release = claimed.sort( mostAdvancedFirst ).slice( picked ).map( p => p.id )

      if( release.length )
        await Piece.update( {shipmentId: null}, {where: {id: release}, transaction} )
    }

    if( picked )
      await line.update( {quantity: picked}, {transaction} )
    else
      await line.destroy( {transaction} )
  }
}

// Takes up to `amount` of a product off the Order's unpacked Shipments -
// only what's not been picked, newest Shipment first - so its Order can
// carry less of it: a built product's least advanced claimed Pieces are
// unclaimed (the Ready ones its picking needs stay), a line left with
// nothing goes, and so does a Shipment left with no lines. Runs in the
// caller's transaction (libs/orderLines.js). -> how much it took off.
export async function freeUnpicked( orderId, productId, amount, transaction )
{
  const shipments = await Shipment.findAll( {
    where: {orderId, packedAt: null},
    order: [['id', 'DESC']],
    transaction,
    lock: transaction.LOCK.UPDATE,
  } )

  let freed = 0

  for( const shipment of shipments )
  {
    if( freed >= amount )
      break

    const line = await ShipmentLine.findOne( {where: {shipmentId: shipment.id, productId}, include: Product, transaction} )

    if( !line )
      continue

    const quantity = Number( line.quantity )
    const taking = Math.min( amount - freed, quantity - Number( line.picked ) )

    if( taking <= 0 )
      continue

    if( makesPieces( line.Product ) )
    {
      const claimed = await Piece.findAll( {where: {shipmentId: shipment.id, productId}, transaction} )
      const release = claimed.sort( mostAdvancedFirst ).reverse().slice( 0, taking ).map( p => p.id )

      await Piece.update( {shipmentId: null}, {where: {id: release}, transaction} )
    }

    if( quantity - taking > 0 )
      await line.update( {quantity: quantity - taking}, {transaction} )
    else
      await line.destroy( {transaction} )

    freed += taking

    if( await ShipmentLine.count( {where: {shipmentId: shipment.id}, transaction} ) )
      await syncPicked( shipment, transaction )
    else
      await shipment.destroy( {transaction} )
  }

  return freed
}

// Only until it's packed; anything picked goes back into Stock.
export async function deleteShipment( id )
{
  return sequelize.transaction( async transaction => {
    const shipment = await lockShipment( id, transaction )

    if( shipment.packedAt )
      throw new Error( 'A packed shipment can\'t be deleted - undo Packing first' )

    for( const line of await ShipmentLine.findAll( {where: {shipmentId: id}, transaction} ) )
      if( Number( line.picked ) )
        await adjustStock( line.productId, Number( line.picked ), transaction )

    await releaseLines( shipment, transaction )
    await shipment.destroy( {transaction} )
  } )
}

// Sets how much of one Shipment line has been picked (0 to its
// quantity; for a built product, no more than its Pieces that are Ready;
// for a tracked one, no more than is on hand), moving the difference out
// of or back into Stock. Only until the Shipment is packed.
// -> {picked, step}
export async function setLinePicked( lineId, picked )
{
  return sequelize.transaction( async transaction => {
    const line = await ShipmentLine.findByPk( lineId, {include: Product, transaction} )

    if( !line )
      throw new Error( 'That shipment line no longer exists' )

    const shipment = await lockShipment( line.shipmentId, transaction )

    if( shipment.packedAt )
      throw new Error( 'It\'s already packed - undo Packing to change what was picked' )

    const quantity = Number( line.quantity )
    const n = Number( picked )

    if( picked === '' || picked == null || !Number.isFinite( n ) || n < 0 || n > quantity )
      throw new Error( `${what( line.Product )}: picked must be 0 to ${quantity}` )

    if( makesPieces( line.Product ) )
    {
      if( !Number.isInteger( n ) )
        throw new Error( `${what( line.Product )}: pieces are picked whole` )

      const ready = await readyPieces( shipment.id, line.productId, transaction )

      if( n > ready )
        throw new Error( `${what( line.Product )}: only ${ready} of its pieces ${ready === 1 ? 'is' : 'are'} Ready` )
    }

    const delta = n - Number( line.picked )

    // What's on hand already excludes what this line picked before
    if( delta > 0 && !makesPieces( line.Product ) )
    {
      const stock = await StockItem.findOne( {where: {productId: line.productId}, transaction, lock: transaction.LOCK.UPDATE} )
      const onHand = stock ? Math.max( 0, Number( stock.quantity ) ) : Infinity

      if( delta > onHand )
        throw new Error( onHand
          ? `${what( line.Product )}: only ${onHand} more in stock - ${Number( line.picked ) + onHand} can be picked`
          : `${what( line.Product )}: none in stock` )
    }

    if( delta )
    {
      await adjustStock( line.productId, -delta, transaction )
      await line.update( {picked: n}, {transaction} )
    }

    await syncPicked( shipment, transaction )

    return {picked: n, step: shipment.pickedAt ? 'Packing' : 'Picking'}
  } )
}

// How far into the future a step's time may be - clocks differ a little
const CLOCK_SLACK = 5 * 60 * 1000

// The shop's clock, not the server's (UTC on Vercel)
const shortTime = at => at.toLocaleString( 'en-US', {timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'} )

const MINUTE = 60 * 1000

// When a step was done: `at` (a Date or ISO string), else now - never in
// the future, nor before the Shipment's last step done. A time is given
// to the minute (MarkShipmentDialog), while picking stamps the second it
// finished, so a time in the same minute as the last step counts as
// after it - and is stored as no earlier than it, keeping steps in order.
function doneAtTime( shipment, at )
{
  const when = at ? new Date( at ) : new Date()

  if( Number.isNaN( when.getTime() ) )
    throw new Error( 'That isn\'t a valid date and time' )

  if( when.getTime() > Date.now() + CLOCK_SLACK )
    throw new Error( 'That time is still to come' )

  const last = lastDoneAt( shipment )

  if( !last || when >= last )
    return when

  if( Math.floor( when / MINUTE ) < Math.floor( last / MINUTE ) )
    throw new Error( `That's before its last step (${shortTime( last )})` )

  return last
}

// Marks the Shipment as having done `step` (by default its next one) at
// `at` (by default now), along with any step before it not yet done - not
// Picking alone, which is done line by line (setLinePicked()). Packing
// needs something picked, and trims it to that (trimToPicked()), marking
// Picking done with it. Paperwork needs
// a transport mode (and a carrier, for the carrier modes) - see
// whyNotMark(). -> the step marked.
export async function markShipment( id, step, at )
{
  return sequelize.transaction( async transaction => {
    const shipment = await lockShipment( id, transaction )
    const lines = await ShipmentLine.findAll( {where: {shipmentId: id}, include: Product, transaction} )
    const target = step ?? SHIPMENT_STEPS.find( s => !shipment[s.doneAt] && s.step !== 'Picking' )?.step

    if( !target )
      throw new Error( 'This shipment has already been handed off' )

    const reason = whyNotMark( {...shipment.get(), Lines: lines}, target )

    if( reason )
      throw new Error( reason )

    const when = doneAtTime( shipment, at )

    if( !shipment.packedAt )
      await trimToPicked( shipment, lines, transaction )
    const through = SHIPMENT_STEPS.slice( 0, SHIPMENT_STEPS.findIndex( s => s.step === target ) + 1 )

    await shipment.update( Object.fromEntries( through.filter( s => !shipment[s.doneAt] ).map( s => [s.doneAt, when] ) ), {transaction} )

    return target
  } )
}

// Undoes the Shipment's last step done - back to Packing at most; to
// un-pick, uncheck its products. -> the step undone.
export async function revertShipment( id )
{
  return sequelize.transaction( async transaction => {
    const shipment = await lockShipment( id, transaction )
    const last = SHIPMENT_STEPS.filter( s => shipment[s.doneAt] ).at( -1 )

    if( !last || last.step === 'Picking' )
      throw new Error( 'Nothing to undo - uncheck its products to un-pick them' )

    await shipment.update( {[last.doneAt]: null}, {transaction} )

    return last.step
  } )
}

// Pieces claimed by a Shipment line that's been at least partly picked -
// picking doesn't say which of its Pieces left the shelf, so none of them
// can step back out of Ready until that line is un-picked.
export async function pickedPieceIds( pieceIds, transaction )
{
  const pieces = await Piece.findAll( {where: {id: pieceIds, shipmentId: {[Op.ne]: null}}, attributes: ['id', 'shipmentId', 'productId'], transaction} )

  if( !pieces.length )
    return new Set()

  const lines = await ShipmentLine.findAll( {
    where: {shipmentId: [...new Set( pieces.map( p => p.shipmentId ) )], picked: {[Op.gt]: 0}},
    attributes: ['shipmentId', 'productId'],
    transaction,
  } )

  const picked = new Set( lines.map( l => `${l.shipmentId}:${l.productId}` ) )

  return new Set( pieces.filter( p => picked.has( `${p.shipmentId}:${p.productId}` ) ).map( p => p.id ) )
}
