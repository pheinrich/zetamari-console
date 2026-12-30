'use server'

import { unauthorized } from 'next/navigation'

import { Op } from 'sequelize'

import Person from '@/db/models/Person'
import GroutingDay from '@/db/models/GroutingDay'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Order from '@/db/models/Order'
import Piece from '@/db/models/Piece'
import PiecePhaseChange from '@/db/models/PiecePhaseChange'
import Product from '@/db/models/Product'
import Shipment, { ShipmentLine } from '@/db/models/Shipment'
import Settings from '@/db/models/Settings'
import CostFactor from '@/db/models/CostFactor'
import ProductCostOverride from '@/db/models/ProductCostOverride'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { COSTING_INCLUDE } from '@/db/costingInclude'
import { getPhaseSequence, getPieceDurationHours, isSubstrate, skipsGlass } from '@/libs/pieceScheduling'
import { pickedPieceIds } from '@/libs/shipments'
import { adjustStock } from '@/libs/stock'
import { markOrdersScheduleStale } from '@/db/actions/scheduling'
import { orderShipDate } from '@/utils/shipDate'

// Order-level status the /pipeline table filters on - not a stored
// column, derived fresh each read from the order's Pieces still shown
// (those not yet handed off on a Shipment). 'ready' means they're all
// Ready - made, waiting to ship; 'new' means they're all still untouched
// at their sequence's first phase (see
// PHASE_SEQUENCES); anything else is 'in-progress'.
function orderStatus( order, orderPieces, productsById )
{
  if( orderPieces.every( p => p.phase === 'Ready' ) )
    return 'ready'

  const allAtFirstPhase = orderPieces.every( p => {
    const sequence = getPhaseSequence( productsById[p.productId] )

    return p.phase === sequence[0]
  } )

  return allAtFirstPhase ? 'new' : 'in-progress'
}

// Every Piece not yet handed off on a Shipment - less the Ready ones
// already picked for one - for the /pipeline
// table - grouped/filtered/tabbed client-side. Both associations are
// declared directly on Piece.js, unlike OrderProduct's, so a plain eager
// include works here without the manual-join workaround order.js needs.
// ensureProjectionsFresh() first so each Order's promisedDate/
// promisedDateOrigin/groutingDayId are current, same as readOrders() -
// the grouting/ship-date columns would otherwise show stale projections.
// Each piece's flattened Order carries a computed `status` (see
// orderStatus() above), mirroring order.js's withAtRisk() pattern, and
// its ship date (utils/shipDate.js - the Promised Date, else 3 business
// days after the order). `forClass` marks a class seat's substrate.
export async function readPiecesForProduction()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const pieces = await Piece.findAll( {
    include: [
      Product,
      {model: Order, include: [{model: Person, as: 'Customer'}, GroutingDay]},
      {model: Shipment, required: false, attributes: ['id', 'pickedAt', 'handedOffAt']},
    ],
    where: {[Op.or]: [{shipmentId: null}, {'$Shipment.handedOffAt$': null}]},   // not yet shipped
    order: [['id', 'ASC']],
  } )

  const piecesJson = pieces.map( p => p.toJSON() )
  const productsById = Object.fromEntries( piecesJson.map( p => [p.productId, p.Product] ) )

  const piecesByOrderId = {}

  for( const p of piecesJson )
    (piecesByOrderId[p.orderId] ??= []).push( p )

  // A Ready Piece picked for a Shipment has left the shelf - the
  // Shipments page tracks it from here, even before it's handed off. It
  // still counts toward its Order's status above. Picking counts a line's
  // units without saying which of its Pieces they were, so a line with
  // `picked` of n takes out n of its Ready Pieces.
  const claimed = piecesJson.filter( p => p.phase === 'Ready' && p.shipmentId )

  const lines = claimed.length
    ? await ShipmentLine.findAll( {
      where: {shipmentId: [...new Set( claimed.map( p => p.shipmentId ) )], picked: {[Op.gt]: 0}},
      attributes: ['shipmentId', 'productId', 'picked'],
    } )
    : []

  const toHide = new Map( lines.map( l => [`${l.shipmentId}:${l.productId}`, Math.floor( Number( l.picked ) )] ) )
  const picked = new Set()

  for( const p of claimed )
  {
    const key = `${p.shipmentId}:${p.productId}`

    if( toHide.get( key ) > 0 )
    {
      picked.add( p.id )
      toHide.set( key, toHide.get( key ) - 1 )
    }
  }

  // By Order, not by the seat's substrate, which the Order's product can be
  // changed from (to a special, say)
  const seats = await LiveClassAttendee.findAll( {where: {orderId: {[Op.ne]: null}}, attributes: ['orderId', 'substrateId']} )
  const substrateByOrderId = new Map( seats.map( s => [s.orderId, s.substrateId] ) )

  return piecesJson.filter( p => !picked.has( p.id ) ).map( p => {
    const ship = orderShipDate( p.Order )

    return {
      ...p,
      forClass: substrateByOrderId.has( p.orderId ) && (isSubstrate( p.Product ) || substrateByOrderId.get( p.orderId ) === p.productId),
      Order: {...p.Order, status: orderStatus( p.Order, piecesByOrderId[p.orderId], productsById ), shipDate: ship.date, shipDateOrigin: ship.origin},
    }
  } )
}

// Shared setup for advancePieces()/revertPieces() - both need the same
// Pieces-by-id plus every product/settings/cost-factor lookup
// getPieceDurationHours() takes, just walk getPhaseSequence() in
// opposite directions. Returns null (rather than throwing) when there's
// nothing to do, so callers can early-return the same {advanced: 0}/
// {reverted: 0} shape without a redundant length check of their own.
async function loadPhaseWalkContext( pieceIds )
{
  if( !pieceIds?.length )
    return null

  const pieces = await Piece.findAll( {where: {id: pieceIds}} )

  if( 0 === pieces.length )
    return null

  const productIds = [...new Set( pieces.map( p => p.productId ) )]

  const [products, settings, costFactors, overrides] = await Promise.all( [
    Product.findAll( {where: {id: productIds}, include: COSTING_INCLUDE} ),
    Settings.findOne(),
    CostFactor.findAll(),
    ProductCostOverride.findAll( {where: {productId: productIds}} ),
  ] )

  const productsById = Object.fromEntries( products.map( p => [p.id, p.toJSON()] ) )
  const settingsJson = settings?.toJSON()
  const costFactorsByKey = Object.fromEntries( costFactors.map( f => [f.key, f.toJSON()] ) )

  const overrideByProductFactor = {}

  for( const o of overrides )
    (overrideByProductFactor[o.productId] ??= {})[o.costFactorId] = o.toJSON()

  return {pieces, productsById, settingsJson, costFactorsByKey, overrideByProductFactor}
}

// Moves each Piece to its next phase - walking getPhaseSequence() (kit
// vs finished, same as the recalculation engine) from its current phase
// forward one step, skipping *only* Glass when its getPieceDurationHours()
// is 0 (Q17 - the common case where nothing needs hand-cutting). Every
// other phase always gets its own click, even when its computed
// duration happens to be 0 (e.g. a product missing geometry/cost-factor
// configuration) - a 0-hour *estimate* isn't the same as "this
// production step doesn't happen," and treating it that way jumped
// straight to Finishing the moment any phase's duration was unknown.
// Found live: advancing a piece skipped everything after Design.
//
// simulateBacklog() (pieceScheduling.js) separately treats any 0-hour
// phase as instant for *timing* purposes - that's fine and unrelated
// to this: it never changes which phase value gets persisted, only how
// long the simulation spends on a phase it's just walking through in
// memory. This function is the only place phase state is written, so
// it's the only place "skip" has to mean "the step doesn't happen."
// A Piece already at (or past) the last real phase is left alone, not
// errored - reported via the returned `advanced` count instead, since a
// batch selection may legitimately mix pieces at different points in
// their own sequences.
// Records a Piece's move to `toPhase` in its phase history, as it happens.
function logPhaseChange( piece, toPhase, transaction )
{
  return PiecePhaseChange.create( {pieceId: piece.id, fromPhase: piece.phase, toPhase, changedAt: new Date(), source: 'console'}, {transaction} )
}

export async function advancePieces( pieceIds )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const ctx = await loadPhaseWalkContext( pieceIds )

  if( !ctx )
    return {success: true, advanced: 0}

  let advanced = 0
  const affectedOrderIds = new Set()

  await sequelize.transaction( async t => {
    for( const piece of ctx.pieces )
    {
      const product = ctx.productsById[piece.productId]
      const sequence = getPhaseSequence( product )
      const currentIndex = sequence.indexOf( piece.phase )

      let nextIndex = currentIndex + 1

      while( nextIndex < sequence.length
        && 'Glass' === sequence[nextIndex]
        && skipsGlass( product, getPieceDurationHours( sequence[nextIndex], product, ctx.settingsJson, ctx.costFactorsByKey, ctx.overrideByProductFactor[piece.productId] ) ) )
        nextIndex++

      if( nextIndex >= sequence.length )
        continue // already at the last real phase - nothing to advance to

      await logPhaseChange( piece, sequence[nextIndex], t )
      await piece.update( {phase: sequence[nextIndex]}, {transaction: t} )

      // Made: counted into Stock (when its Product's stock is tracked)
      if( sequence[nextIndex] === 'Ready' )
        await adjustStock( piece.productId, 1, t )

      advanced++
      affectedOrderIds.add( piece.orderId )
    }
  } )

  await markOrdersScheduleStale( [...affectedOrderIds] )

  return {success: true, advanced}
}

// The mirror of advancePieces() - walks getPhaseSequence() one step
// *backward*, skipping back over a zero-duration Glass the same way
// Advance skips forward over it, and silently no-ops a Piece already at
// index 0 (Design) rather than erroring, for the same batch-selection
// reason advancePieces() no-ops at the end of the sequence.
export async function revertPieces( pieceIds )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const ctx = await loadPhaseWalkContext( pieceIds )

  if( !ctx )
    return {success: true, reverted: 0}

  let reverted = 0
  const affectedOrderIds = new Set()

  await sequelize.transaction( async t => {
    const picked = await pickedPieceIds( ctx.pieces.map( p => p.id ), t )

    for( const piece of ctx.pieces )
    {
      if( picked.has( piece.id ) )
        continue // picked for a Shipment - undo that first
      const product = ctx.productsById[piece.productId]
      const sequence = getPhaseSequence( product )
      const currentIndex = sequence.indexOf( piece.phase )

      let prevIndex = currentIndex - 1

      while( prevIndex >= 0
        && 'Glass' === sequence[prevIndex]
        && skipsGlass( product, getPieceDurationHours( sequence[prevIndex], product, ctx.settingsJson, ctx.costFactorsByKey, ctx.overrideByProductFactor[piece.productId] ) ) )
        prevIndex--

      if( prevIndex < 0 )
        continue // already at the first phase - nothing to revert to

      await logPhaseChange( piece, sequence[prevIndex], t )
      await piece.update( {phase: sequence[prevIndex]}, {transaction: t} )

      // Back from Ready: no longer made, so out of Stock again
      if( sequence[currentIndex] === 'Ready' )
        await adjustStock( piece.productId, -1, t )

      reverted++
      affectedOrderIds.add( piece.orderId )
    }
  } )

  await markOrdersScheduleStale( [...affectedOrderIds] )

  return {success: true, reverted}
}

// Moves each Piece straight to `phase` - the Phases tab's Advance to /
// Revert to menus. Only Pieces that can go there move: the phase must be
// in the Piece's own sequence (a kit never enters Gluing or Grouting),
// lie in the asked direction ('advance' later, 'revert' earlier), and a
// Piece picked for a Shipment can't go back (undo the picking first).
// Stock follows Ready, same as advancePieces()/revertPieces(). Returns
// how many moved of those asked.
export async function movePiecesToPhase( pieceIds, phase, direction )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const ctx = await loadPhaseWalkContext( pieceIds )

  if( !ctx )
    return {success: true, moved: 0, total: 0}

  let moved = 0
  const affectedOrderIds = new Set()

  await sequelize.transaction( async t => {
    const picked = 'revert' === direction ? await pickedPieceIds( ctx.pieces.map( p => p.id ), t ) : new Set()

    for( const piece of ctx.pieces )
    {
      const sequence = getPhaseSequence( ctx.productsById[piece.productId] )
      const from = sequence.indexOf( piece.phase )
      const to = sequence.indexOf( phase )

      if( to < 0 || ('advance' === direction ? to <= from : to >= from) || picked.has( piece.id ) )
        continue

      await logPhaseChange( piece, phase, t )
      await piece.update( {phase}, {transaction: t} )

      if( 'Ready' === phase )
        await adjustStock( piece.productId, 1, t )
      else if( 'Ready' === sequence[from] )
        await adjustStock( piece.productId, -1, t )

      moved++
      affectedOrderIds.add( piece.orderId )
    }
  } )

  await markOrdersScheduleStale( [...affectedOrderIds] )

  return {success: true, moved, total: ctx.pieces.length}
}
