import { Op } from 'sequelize'

import BasicEvent from '@/db/models/BasicEvent'
import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Piece from '@/db/models/Piece'
import Product from '@/db/models/Product'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import sequelize from '@/db/sequelize'
import { makesPieces } from '@/libs/channelOrders/accept'
import { localDate } from '@/libs/channelOrders/classSeats'
import { addOrderUnit, deleteOrders, removeOrderUnit } from '@/libs/orderLines'
import { firstPhase, PHASE_ORDER } from '@/libs/pieceScheduling'
import { qboDocUrl } from '@/libs/quickbooksDocs'
import { includedSubstrateSku, upgradeSkuOf } from '@/utils/classSubstrates'

// What each class seat's student makes their piece on - its substrate, a
// bare mirror frame or birdhouse base - and the Order that gets it made in
// time: see CONTEXT.md's Class Substrate. The rules kept here:
//
// - A seat enrolled in an upcoming class starts with the substrate the
//   class includes, on an Order of its own: the student's (or, for a guest
//   with no customer record, the buyer's), due the day before the class,
//   and linked to the sale the seat came from.
// - Only an enrolled seat, in a class still to come, gets an Order.
// - Changing the substrate changes that Order. A replaced piece nobody has
//   started just goes; one that's under way is kept, for another student
//   waiting for the same or else for stock.
// - Nothing here writes to QuickBooks. The seat remembers which substrate
//   its invoice carries, so that one that needs updating shows.

const WITH_DATES = {model: BasicEvent, attributes: ['startDatetime']}

// A class's first day in the studio's time zone, or null
export function classDay( liveClass )
{
  const starts = (liveClass?.BasicEvents ?? []).map( e => +new Date( e.startDatetime ) )

  return starts.length ? localDate( Math.min( ...starts ) ) : null
}

// Everything for a class is due the day before it starts
export function substrateDue( liveClass )
{
  const day = classDay( liveClass )

  return day && new Date( +new Date( `${day}T00:00:00Z` ) - 86400000 ).toISOString().slice( 0, 10 )
}

const isUpcoming = liveClass => (classDay( liveClass ) ?? '') >= localDate( Date.now() )

const seatName = seat => [seat.firstName, seat.lastName].filter( Boolean ).join( ' ' ) || 'Guest'

const EDGES = {silver: 'Silver', gold: 'Gold'}

// What its Order's line says, and so tells whose it is
const lineDescription = (seat, liveClass) => [seatName( seat ), liveClass.name, EDGES[seat.substrateColor], seat.colorNotes?.trim()].filter( Boolean ).join( ' - ' )

const classOf = (seat, transaction) => LiveClass.findByPk( seat.liveClassId, {include: [WITH_DATES], transaction} )

async function lockSeat( id, transaction )
{
  const seat = await LiveClassAttendee.findByPk( id, {transaction, lock: transaction.LOCK.UPDATE} )

  if( !seat )
    throw new Error( 'That attendee is no longer in this class' )

  return seat
}

// The sale a seat was bought in: the one it was enrolled from or, for one
// entered by hand before its sale arrived, the customer's for the class.
export async function saleOf( seat, transaction )
{
  const where = seat.channelOrderLineId ? {id: seat.channelOrderLineId} : seat.customerId ? {liveClassId: seat.liveClassId} : null

  return where && ChannelOrder.findOne( {
    where: seat.channelOrderLineId ? {} : {customerId: seat.customerId, status: 'accepted'},
    include: [{model: ChannelOrderLine, as: 'Lines', attributes: ['id'], where}, {model: QuickBooksDoc, as: 'QboDocs'}],
    transaction,
  } )
}

// Gives the seat the Order its substrate needs, if it needs one and has none.
async function ensureOrder( seat, liveClass, transaction )
{
  if( !seat.substrateId || seat.orderId || seat.status !== 'enrolled' || !isUpcoming( liveClass ) )
    return

  const product = await Product.findByPk( seat.substrateId, {transaction} )
  const sale = seat.channelOrderLineId ? await saleOf( seat, transaction ) : null

  const order = await Order.create( {
    customerId: seat.customerId ?? sale?.customerId ?? seat.payerId ?? null,
    promisedDate: substrateDue( liveClass ),
    promisedDateOrigin: 'explicit',
  }, {transaction} )

  await addOrderUnit( order.id, product, lineDescription( seat, liveClass ), transaction )

  if( sale )
    await ChannelOrderOrder.create( {channelOrderId: sale.id, orderId: order.id}, {transaction} )

  await seat.update( {orderId: order.id}, {transaction} )
}

// Takes the seat's substrate off its Order, deleting the Order if that was
// all of it. -> the Order a piece already under way was kept on, or null.
async function releaseOrder( seat, liveClass, giveTo, transaction )
{
  if( !seat.orderId )
    return null

  const orderId = seat.orderId
  const product = seat.substrateId && await Product.findByPk( seat.substrateId, {transaction} )
  const keptOn = product ? await removeOrderUnit( orderId, product, {description: lineDescription( seat, liveClass ), giveTo}, transaction ) : null

  await seat.update( {orderId: null}, {transaction} )

  if( !await OrderProduct.count( {where: {orderId}, transaction} ) )
    await deleteOrders( [orderId], transaction )

  return keptOn
}

// A newly enrolled seat's included substrate, and its Order. `payerId` is
// the buyer, for a guest's.
export async function enrollSubstrate( seat, {payerId = null} = {}, transaction )
{
  const liveClass = await classOf( seat, transaction )
  const sku = isUpcoming( liveClass ) ? includedSubstrateSku( liveClass ) : null
  const included = sku && await Product.findOne( {where: {sku}, transaction} )

  if( !included )
    return

  seat.payerId = payerId
  await seat.update( {substrateId: included.id, billedSubstrateId: included.id}, {transaction} )
  await ensureOrder( seat, liveClass, transaction )
}

// Changes a seat's substrate (`substrateId` null for none), edge and
// colors. `giveTo` is another seat, waiting for the same substrate as this
// one had, that gets its piece if that's under way. -> {keptOn}
export async function setSeatSubstrate( id, {substrateId, substrateColor, colorNotes, giveTo = null} )
{
  return sequelize.transaction( async transaction => {
    const seat = await lockSeat( id, transaction )
    const liveClass = await classOf( seat, transaction )
    const before = lineDescription( seat, liveClass )
    const product = substrateId ? await Product.findByPk( substrateId, {transaction} ) : null

    if( substrateId && !product )
      throw new Error( 'That substrate no longer exists' )

    if( substrateColor && !EDGES[substrateColor] )
      throw new Error( 'The edge is silver, gold or undecided' )

    const looks = {substrateColor: substrateColor || null, colorNotes: colorNotes?.trim() || null}
    let keptOn = null

    if( (product?.id ?? null) === seat.substrateId )
      await seat.update( looks, {transaction} )
    else if( !isUpcoming( liveClass ) )
    {
      // Only a correction to the record: its Order has been and gone
      await seat.update( {...looks, substrateId: product?.id ?? null}, {transaction} )

      return {keptOn}
    }
    else if( seat.orderId && product )
    {
      // The same Order, with the new substrate in place of the old
      const old = seat.substrateId && await Product.findByPk( seat.substrateId, {transaction} )
      const taker = giveTo ? await lockSeat( giveTo, transaction ) : null

      if( taker && (taker.substrateId !== seat.substrateId || !taker.orderId || taker.orderId === seat.orderId) )
        throw new Error( `${seatName( taker )} isn't waiting for the same substrate any more` )

      if( old )
        keptOn = await removeOrderUnit( seat.orderId, old, {description: before, giveTo: taker?.orderId}, transaction )

      await seat.update( {...looks, substrateId: product.id}, {transaction} )
      await addOrderUnit( seat.orderId, product, lineDescription( seat, liveClass ), transaction )

      return {keptOn}
    }
    else
    {
      const taker = giveTo ? await lockSeat( giveTo, transaction ) : null

      keptOn = await releaseOrder( seat, liveClass, taker?.orderId ?? null, transaction )
      await seat.update( {...looks, substrateId: product?.id ?? null}, {transaction} )
    }

    await ensureOrder( seat, liveClass, transaction )
    await describeLine( seat, before, lineDescription( seat, liveClass ), transaction )

    return {keptOn}
  } )
}

// Its Order's line follows the seat's name and colors, unless someone has
// written their own there
async function describeLine( seat, before, after, transaction )
{
  if( seat.orderId && before !== after )
    await OrderProduct.update( {description: after}, {where: {orderId: seat.orderId, productId: seat.substrateId, description: before}, transaction} )
}

// Changes a seat with `change( seat, transaction )`, and keeps its Order in
// step: made once it's enrolled, dropped if it's cancelled or waitlisted,
// and following its name and customer. -> {seat, keptOn}
export async function changeSeat( id, change )
{
  return sequelize.transaction( async transaction => {
    const seat = await lockSeat( id, transaction )
    const liveClass = await classOf( seat, transaction )
    const before = lineDescription( seat, liveClass )
    const wasFor = seat.customerId

    await change( seat, transaction )

    const keptOn = ['cancelled', 'waitlisted'].includes( seat.status ) ? await releaseUnlessPast( seat, liveClass, transaction ) : null

    await ensureOrder( seat, liveClass, transaction )
    await describeLine( seat, before, lineDescription( seat, liveClass ), transaction )

    // Not when the Order is shared with something else of that customer's
    if( seat.orderId && seat.customerId !== wasFor && await OrderProduct.count( {where: {orderId: seat.orderId}, transaction} ) === 1 )
    {
      const customerId = seat.customerId ?? (await saleOf( seat, transaction ))?.customerId ?? null

      await Order.update( {customerId}, {where: {id: seat.orderId}, transaction} )
    }

    return {seat, keptOn}
  } )
}

// Removes a seat, and its substrate from its Order. -> {keptOn}
export async function removeSeat( id )
{
  return sequelize.transaction( async transaction => {
    const seat = await lockSeat( id, transaction )
    const keptOn = await releaseUnlessPast( seat, await classOf( seat, transaction ), transaction )

    await seat.destroy( {transaction} )

    return {keptOn}
  } )
}

// Deletes a class with its seats and their substrates' Orders.
export async function removeClass( liveClass )
{
  return sequelize.transaction( async transaction => {
    for( const seat of await LiveClassAttendee.findAll( {where: {liveClassId: liveClass.id, orderId: {[Op.ne]: null}}, transaction} ) )
      await releaseUnlessPast( seat, await classOf( seat, transaction ), transaction )

    await liveClass.destroy( {transaction} )
  } )
}

// A past class's substrates have been used: their Orders are history
async function releaseUnlessPast( seat, liveClass, transaction )
{
  return isUpcoming( liveClass ) ? releaseOrder( seat, liveClass, null, transaction ) : null
}

// Runs `change`, which may move a class's dates, and moves the due dates of
// its substrates' Orders along - except any set to something else by hand.
// A class given its first date gets the Orders it couldn't have before.
export async function withClassDates( liveClassId, change )
{
  if( !liveClassId )
    return change()

  const read = () => LiveClass.findByPk( liveClassId, {include: [WITH_DATES]} )
  const before = substrateDue( await read() )
  const result = await change()
  const liveClass = await read()
  const after = liveClass && substrateDue( liveClass )

  if( !after || after === before )
    return result

  const seats = await LiveClassAttendee.findAll( {where: {liveClassId}} )
  const orderIds = seats.map( s => s.orderId ).filter( Boolean )

  if( orderIds.length )
    await Order.update( {promisedDate: after, promisedDateOrigin: 'explicit', scheduleStale: true}, {where: {id: orderIds, promisedDate: before}} )

  if( !before )
    for( const seat of seats )
      await sequelize.transaction( async transaction => {
        const locked = await lockSeat( seat.id, transaction )

        if( locked.substrateId )
          await ensureOrder( locked, liveClass, transaction )
        else if( locked.status === 'enrolled' )
          await enrollSubstrate( locked, {}, transaction )
      } )

  return result
}

// Every product a seat's substrate can be
export async function substrateOptions()
{
  return (await Product.findAll( {
    where: {[Op.or]: [{sku: {[Op.like]: 'MSM%'}}, {sku: {[Op.like]: 'MSB%'}}], status: 'visible'},
    attributes: ['id', 'sku', 'name', 'type'],
    order: [['sku', 'ASC']],
  } )).map( p => p.toJSON() )
}

// Each of a class's seats' substrates, as its page shows them -> {seat id:
// {product, invoice, canCheck, orderId, phase, started, takers, billing}}.
//
// `phase` is where its piece is, 'Ready' for a base from inventory, null
// with no Order. `takers` are the other seats that could have its piece if
// it were swapped: waiting for the same, theirs not started. `billing`, on
// a seat whose invoice (`invoice`, {url, label}, when it's known) still needs
// its change, is {sku, was}.
export async function seatSubstrates( liveClassId )
{
  const liveClass = await LiveClass.findByPk( liveClassId, {include: [WITH_DATES]} )
  const seats = await LiveClassAttendee.findAll( {where: {liveClassId}, include: [{model: Product, as: 'Substrate', attributes: ['id', 'sku', 'name', 'type']}]} )
  const productIds = [...new Set( seats.map( s => s.substrateId ).filter( Boolean ) )]

  // Every seat with an Order for one of the same substrates
  const waiting = productIds.length
    ? await LiveClassAttendee.findAll( {where: {substrateId: productIds, orderId: {[Op.ne]: null}, status: 'enrolled'}, include: [{model: LiveClass, include: [WITH_DATES]}]} )
    : []

  const orderIds = [...new Set( [...seats, ...waiting].map( s => s.orderId ).filter( Boolean ) )]
  const pieces = orderIds.length ? await Piece.findAll( {where: {orderId: orderIds, productId: productIds}} ) : []
  const phases = new Map()   // `order:product` -> its least advanced piece's phase

  for( const p of pieces )
  {
    const key = `${p.orderId}:${p.productId}`

    if( !phases.has( key ) || PHASE_ORDER.indexOf( p.phase ) < PHASE_ORDER.indexOf( phases.get( key ) ) )
      phases.set( key, p.phase )
  }

  const phaseOf = seat => phases.get( `${seat.orderId}:${seat.substrateId}` ) ?? null
  const included = includedSubstrateSku( liveClass )
  const includedId = included ? (await Product.findOne( {where: {sku: included}, attributes: ['id']} ))?.id ?? null : null
  const billed = await Product.findAll( {where: {id: seats.map( s => s.billedSubstrateId ).filter( Boolean )}, attributes: ['id', 'sku', 'name']} )
  const billedById = new Map( billed.map( p => [p.id, p] ) )

  const views = await Promise.all( seats.map( async seat => {
    const product = seat.Substrate?.toJSON() ?? null
    const fromStock = Boolean( product && !makesPieces( product ) )
    const phase = !seat.orderId ? null : fromStock ? 'Ready' : phaseOf( seat )
    const started = Boolean( phase && !fromStock && phase !== firstPhase( product ) )

    // The included one costs nothing, so having it, or none, bills the same
    const free = id => !id || id === includedId
    const owed = ['enrolled', 'completed'].includes( seat.status ) && seat.substrateId !== seat.billedSubstrateId && !(free( seat.substrateId ) && free( seat.billedSubstrateId ))
    const sale = seat.qboInvoiceId ? null : await saleOf( seat )
    const docs = sale?.QboDocs ?? []
    const doc = docs.find( d => d.type === 'Invoice' ) ?? docs[0]

    return [seat.id, {
      product,
      invoice: seat.qboInvoiceId ? seatInvoice( seat ) : doc ? {url: qboDocUrl( doc.type, doc.qboId ), label: doc.docNumber ?? doc.qboId} : null,

      // Its invoice may yet turn up in QuickBooks (libs/classInvoices.js)
      canCheck: !seat.qboInvoiceId && !sale && seat.status === 'enrolled' && isUpcoming( liveClass ),
      orderId: seat.orderId,
      phase,
      fromStock,
      started,
      takers: started
        ? waiting
          .filter( w => w.orderId !== seat.orderId && w.substrateId === seat.substrateId && isUpcoming( w.LiveClass ) && phaseOf( w ) === firstPhase( product ) )
          .map( w => ({id: w.id, label: `${seatName( w )} - ${w.LiveClass.name}`}) )
        : [],

      // With a sale that has no invoice yet, that'll have it from the start
      billing: owed && (!sale || doc)
        ? {sku: upgradeSkuOf( product ), was: billedById.get( seat.billedSubstrateId )?.name ?? null}
        : null,
    }]
  } ) )

  return Object.fromEntries( views )
}

// The invoice a hand-entered seat is linked to -> {url, label}
export const seatInvoice = seat => ({url: qboDocUrl( 'Invoice', seat.qboInvoiceId ), label: seat.qboInvoiceNumber ?? seat.qboInvoiceId})

// Someone has put the seat's substrate on its invoice.
export async function markSubstrateBilled( id )
{
  const seat = await LiveClassAttendee.findByPk( id )

  await seat?.update( {billedSubstrateId: seat.substrateId} )
}
