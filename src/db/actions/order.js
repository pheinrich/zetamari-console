'use server'

import { notFound, unauthorized } from 'next/navigation'

import { Op, Sequelize } from 'sequelize'

import Person from '@/db/models/Person'
import GroutingDay from '@/db/models/GroutingDay'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Piece from '@/db/models/Piece'
import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import Product from '@/db/models/Product'
import QuickBooksDoc from '@/db/models/QuickBooksDoc'
import Shipment, { ShipmentLine } from '@/db/models/Shipment'
import StockItem from '@/db/models/StockItem'
import { makesPieces } from '@/libs/channelOrders/accept'
import * as orderLines from '@/libs/orderLines'
import { seatInvoice } from '@/libs/classSubstrates'
import { recordDirectSale } from '@/libs/directSales'
import { firstPhase } from '@/libs/pieceScheduling'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import { linkInvoicesOfEstimates, qboDocsView, qboDocUrl } from '@/libs/quickbooksDocs'
import { createQboDoc, DIRECT_CHANNEL, qboDocTypeFor } from '@/libs/quickbooksSales'
import { orderShipDate } from '@/utils/shipDate'
import { orderFulfillment, shipmentStep } from '@/utils/shipments'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { markAllOrdersScheduleStale, markOrdersScheduleStale } from '@/db/actions/scheduling'

// `lines` is [{productId, quantity, description}, ...] from the intake form's
// repeatable rows. Spawns one Piece per unit of quantity of each
// production item (makesPieces() - finished goods and kits), in its
// first phase, auto-generated 1:1 with the OrderProduct line rather than a
// separate staff-triggered step - Piece rows are what scheduling
// actually operates on from here on; OrderProduct.quantity stays the
// nominal figure entered here (see Piece.js's doc comment). If
// `promisedDate` is supplied, that's an Explicit customer request
// (CONTEXT.md's Promised Date) and is fixed immediately; otherwise both
// promisedDate/promisedDateOrigin are left null for the recalculation
// engine to fill in as Computed on the next read.
export async function createOrder( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  try
  {
    const order = await sequelize.transaction( async t => {
      const order = await Order.create( {
        customerId: data.customerId,
        promisedDate: data.promisedDate || null,
        promisedDateOrigin: data.promisedDate ? 'explicit' : null,
      }, {transaction: t} )

      for( const line of data.lines || [] )
      {
        const quantity = Number( line.quantity ) || 0

        if( quantity <= 0 )
          continue

        await OrderProduct.create( {orderId: order.id, productId: line.productId, quantity, description: line.description?.trim() || null}, {transaction: t} )

        const product = await Product.findByPk( line.productId, {attributes: ['id', 'sku', 'type'], transaction: t} )

        if( !makesPieces( product ) )
          continue

        const pieces = Array.from( {length: quantity}, () => ({orderId: order.id, productId: line.productId, phase: firstPhase( product )}) )

        await Piece.bulkCreate( pieces, {transaction: t} )
      }

      return order
    } )

    await markOrdersScheduleStale( [order.id] )

    return {success: true, id: order.id}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
    {
      const message = error.errors.map( e => e.message ).join( '; ' )

      return {error: `Validation failed: ${message}`}
    }

    return {error: error.message || 'An unexpected error occurred while creating the order'}
  }
}

// Edits Customer/Promised Date only - line items are edited in place on
// the Order page (setOrderLineQuantity() and friends below). Clearing
// promisedDate resets promisedDateOrigin to null too, same as leaving
// it blank at intake - the engine recomputes it as Computed on next
// read.
export async function updateOrder( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const order = await Order.findByPk( data.id )

  if( !order )
    notFound()

  try
  {
    await order.update( {
      customerId: data.customerId,
      promisedDate: data.promisedDate || null,
      promisedDateOrigin: data.promisedDate ? 'explicit' : null,
    } )

    // A Promised Date edit can shift priority ordering (Explicit vs
    // Computed) for every order competing for the same Capacity/
    // Grouting Day, not just this one - see markAllOrdersScheduleStale()'s
    // doc comment.
    await markAllOrdersScheduleStale()

    return {success: true}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
    {
      const message = error.errors.map( e => e.message ).join( '; ' )

      return {error: `Validation failed: ${message}`}
    }

    return {error: error.message || 'An unexpected error occurred while updating the order'}
  }
}

// Pieces has no onDelete: CASCADE on its orderId FK, so they're removed
// by hand (libs/orderLines.js's deleteOrders()). A Channel Order left
// with no Order returns to 'new'.
// Starts the QuickBooks document of one of the Order's sales
// (`channelOrderId`), or, for an Order entered by hand, records its
// direct sale and starts that one's Invoice. -> {success, type, id,
// docNumber, url, warnings, ...} or {error}. A direct sale is kept even
// when QuickBooks refuses its Invoice, so it can be retried.
export async function startOrderQboDoc( orderId, channelOrderId = null )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  try
  {
    let saleId = channelOrderId && Number( channelOrderId )

    if( saleId )
    {
      if( !await ChannelOrder.count( {where: {id: saleId}, include: [{model: Order, where: {id: orderId}, attributes: [], through: {attributes: []}}]} ) )
        throw new Error( 'That sale isn\'t this order\'s' )
    }
    else
      saleId = await recordDirectSale( Number( orderId ) )

    const doc = await createQboDoc( saleId )

    return {success: true, ...doc, url: qboDocUrl( doc.type, doc.id )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Looks for invoices made in QuickBooks from its sales' estimates ->
// {success, checked, found: [{channelOrderId, docNumber}]} or {error}.
export async function checkOrderQbo( id )
{
  const session = await auth()

  if( !session )
    unauthorized()

  try
  {
    const links = await ChannelOrderOrder.findAll( {where: {orderId: id}} )

    return {success: true, ...await linkInvoicesOfEstimates( links.map( l => l.channelOrderId ) )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

export async function deleteOrder( id )
{
  return deleteOrders( [id] )
}

export async function deleteOrders( ids )
{
  return run( async () => {
    await orderLines.deleteOrders( ids )

    // Freed Capacity/a freed Grouting Day slot can change other orders'
    // projections too.
    await markAllOrdersScheduleStale()
  } )
}

// --- Changing an Order's lines (see libs/orderLines.js) ---

// Each returns {success: true, ...} or {error} - never throws to the page.
async function run( work )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  try
  {
    return {success: true, ...await work()}
  }
  catch( error )
  {
    return {error: error.message || 'Something went wrong'}
  }
}

export async function setOrderLineQuantity( orderId, lineId, quantity )
{
  return run( async () => {
    await orderLines.setOrderLineQuantity( orderId, lineId, quantity )
    await markOrdersScheduleStale( [orderId] )
  } )
}

export async function setOrderLineDescription( orderId, lineId, description )
{
  return run( () => orderLines.setOrderLineDescription( orderId, lineId, description ) )
}

export async function removeOrderLines( orderId, lineIds )
{
  return run( async () => {
    await orderLines.removeOrderLines( orderId, lineIds )
    await markOrdersScheduleStale( [orderId] )
  } )
}

export async function addOrderLine( orderId, productId, quantity )
{
  return run( async () => {
    await orderLines.addOrderLine( orderId, productId, quantity )
    await markOrdersScheduleStale( [orderId] )
  } )
}

// moves: [{lineId, quantity}] -> {orderId} of the new Order
export async function splitOrder( orderId, moves )
{
  return run( async () => {
    const newId = await orderLines.splitOrder( orderId, moves )

    await markOrdersScheduleStale( [orderId, newId] )

    return {orderId: newId}
  } )
}

// -> {orderId} of the surviving (oldest) Order
export async function combineOrders( orderIds )
{
  return run( async () => ({orderId: await orderLines.combineOrders( orderIds )}) )
}

// Every Product, just enough to pick one to add to an Order.
export async function readOrderProductOptions()
{
  const session = await auth()

  if( !session )
    unauthorized()

  const products = await Product.findAll( {attributes: ['id', 'sku', 'name', 'status', 'type', 'units'], order: [['sku', 'ASC']]} )

  return products.map( p => ({...p.toJSON(), makesPieces: makesPieces( p )}) )
}

// isAtRisk is derived, not stored - CONTEXT.md's Projected Completion
// Date entry defines "at risk" as simply projectedCompletionDate
// landing after promisedDate, no buffer.
function withAtRisk( orderJson )
{
  const isAtRisk = !!(orderJson.projectedCompletionDate && orderJson.promisedDate
    && orderJson.projectedCompletionDate > orderJson.promisedDate)

  const ship = orderShipDate( orderJson )

  return {...orderJson, isAtRisk, shipDate: ship.date, shipDateOrigin: ship.origin}
}

// Each Order's Shipments (with their lines and products) and the
// fulfillment derived from them - see utils/shipments.js's
// orderFulfillment(). -> orderId -> {shipments, fulfillment}
async function fulfillmentByOrderId( orderIds )
{
  const [shipments, lines] = await Promise.all( [
    Shipment.findAll( {
      where: {orderId: orderIds},
      include: {model: ShipmentLine, as: 'Lines', include: {model: Product, attributes: ['id', 'sku', 'name', 'type', 'units']}},
      order: [['id', 'ASC']],
    } ),
    OrderProduct.findAll( {where: {orderId: orderIds}, attributes: ['orderId', 'productId', 'quantity']} ),
  ] )

  const result = Object.fromEntries( orderIds.map( id => [id, {shipments: [], lines: []}] ) )

  for( const s of shipments )
    result[s.orderId]?.shipments.push( {...s.toJSON(), step: shipmentStep( s )} )

  for( const l of lines )
    result[l.orderId]?.lines.push( l.toJSON() )

  for( const entry of Object.values( result ) )
    entry.fulfillment = orderFulfillment( entry.lines, entry.shipments )

  return result
}

// The same for every Order at once, for the lists - only what
// orderFulfillment() needs (Shipments' Lines as {productId, quantity}, no
// products), read as plain rows: with thousands of Orders, building a
// Sequelize instance per joined row was most of the lists' load time.
async function allFulfillments()
{
  const [shipments, shipmentLines, lines] = await Promise.all( [
    Shipment.findAll( {attributes: ['id', 'orderId', 'pickedAt', 'packedAt', 'documentedAt', 'handedOffAt'], order: [['id', 'ASC']], raw: true} ),
    ShipmentLine.findAll( {attributes: ['shipmentId', 'productId', 'quantity'], raw: true} ),
    OrderProduct.findAll( {attributes: ['orderId', 'productId', 'quantity'], raw: true} ),
  ] )

  const linesByShipmentId = {}

  for( const l of shipmentLines )
    (linesByShipmentId[l.shipmentId] ??= []).push( l )

  const result = {}
  const entry = orderId => result[orderId] ??= {shipments: [], lines: []}

  for( const s of shipments )
    entry( s.orderId ).shipments.push( {...s, Lines: linesByShipmentId[s.id] ?? [], step: shipmentStep( s )} )

  for( const l of lines )
    entry( l.orderId ).lines.push( l )

  return orderId => {
    const e = result[orderId] ?? {shipments: [], lines: []}

    e.fulfillment ??= orderFulfillment( e.lines, e.shipments )

    return e
  }
}

// What a list needs to name a customer - see utils/customerName.js
const CUSTOMER_NAME_ATTRIBUTES = ['id', 'company', 'firstName', 'lastName', 'email', 'phone']

export async function readOrder( id )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const order = await Order.findByPk( id, {include: [
    {model: Person, as: 'Customer'},
    GroutingDay,
    {   // accepted from - several once combined
      model: ChannelOrder,
      attributes: ['id', 'channel', 'externalOrderId', 'shippingMethod'],
      through: {attributes: []},
      include: [{model: ChannelOrderLine, as: 'Lines', attributes: ['id', 'liveClassId', 'description']}, {model: QuickBooksDoc, as: 'QboDocs'}],
    },
  ]} )

  if( !order )
    notFound()

  // No OrderProduct.belongsTo(Product) association exists - joined by
  // hand instead, same "don't rely on default association aliasing"
  // approach customer.js's readCustomerOrders() already uses for this
  // exact table.
  const orderProducts = await OrderProduct.findAll( {where: {orderId: id}, order: [['id', 'ASC']]} )

  const products = orderProducts.length
    ? await Product.findAll( {where: {id: orderProducts.map( l => l.productId )}} )
    : []

  const productById = Object.fromEntries( products.map( p => [p.id, p.toJSON()] ) )

  // `productQuantity`: the Order's total of the line's product, which can
  // have several lines (utils/specialSku.js) - what its Pieces, Stock and
  // Shipments, kept by product, are measured against
  const productQuantities = {}

  for( const l of orderProducts )
    productQuantities[l.productId] = (productQuantities[l.productId] ?? 0) + Number( l.quantity ?? 0 )

  const lines = orderProducts.map( l => ({...l.toJSON(), productQuantity: productQuantities[l.productId], Product: productById[l.productId], makesPieces: makesPieces( productById[l.productId] )}) )

  // Piece counts grouped by product + phase - shown per product line in
  // the Products table (a flat shop-wide phase count wasn't useful on
  // an order with more than one line item - which phase a count
  // belongs to only means something next to the product it's for).
  const pieceBreakdown = await Piece.findAll( {
    where: {orderId: id},
    attributes: ['productId', 'phase', [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'count']],
    group: ['productId', 'phase'],
  } )

  const phaseCountsByProductId = {}

  for( const row of pieceBreakdown )
    (phaseCountsByProductId[row.productId] ??= {})[row.phase] = Number( row.get( 'count' ) )

  const {shipments, fulfillment} = (await fulfillmentByOrderId( [order.id] ))[order.id]

  // Stock of each product, against what's still to be picked of it (what
  // was picked already came out of Stock): {tracked, onHand, needed}
  const stockRows = lines.length ? await StockItem.findAll( {where: {productId: lines.map( l => l.productId )}} ) : []
  const onHandByProductId = new Map( stockRows.map( r => [r.productId, Number( r.quantity )] ) )
  const pickedByProductId = new Map()

  for( const sh of shipments )
    for( const l of sh.Lines )
      pickedByProductId.set( l.productId, (pickedByProductId.get( l.productId ) ?? 0) + Number( l.picked ) )

  const stockFor = line => ({
    tracked: onHandByProductId.has( line.productId ),
    onHand: onHandByProductId.get( line.productId ) ?? null,
    needed: Math.max( 0, line.productQuantity - (pickedByProductId.get( line.productId ) ?? 0) ),
  })

  // Each Shipment line's claimed Pieces that are Ready, for built products
  const readyRows = await Piece.findAll( {
    where: {orderId: id, shipmentId: {[Op.ne]: null}, phase: 'Ready'},
    attributes: ['shipmentId', 'productId', [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'count']],
    group: ['shipmentId', 'productId'],
  } )

  const readyCount = Object.fromEntries( readyRows.map( r => [`${r.shipmentId}:${r.productId}`, Number( r.get( 'count' ) )] ) )

  const json = order.toJSON()

  // Each sale's QuickBooks documents: their links, or the one it would start.
  // An Order entered by hand has no sale yet; starting its Invoice records
  // one (libs/directSales.js).
  const channelOrders = json.ChannelOrders.map( ({Lines, QboDocs, ...c}) => ({
    ...c,
    qbo: {becomes: QboDocs.length ? null : qboDocTypeFor( c.channel, Lines ), ...qboDocsView( QboDocs )},
  }) )

  // The class seats whose substrates it makes. They're billed on the class's
  // own invoice, so an Order of them starts none, even with no sale behind it.
  const seats = await LiveClassAttendee.findAll( {where: {orderId: id}, include: [{model: LiveClass, attributes: ['id', 'name']}]} )

  return {
    ...withAtRisk( json ),
    ChannelOrders: channelOrders,
    classInvoices: [...new Map( seats.filter( s => s.qboInvoiceId ).map( s => [s.qboInvoiceId, seatInvoice( s )] ) ).values()],
    liveClasses: [...new Map( seats.map( s => [s.liveClassId, s.LiveClass.toJSON()] ) ).values()],
    qbo: channelOrders.length || seats.length ? null : {becomes: qboDocTypeFor( DIRECT_CHANNEL, [] )},
    packedOn: fulfillment.packedOn,
    completedOn: fulfillment.completedOn,
    fulfillment,
    shipments: shipments.map( s => ({
      ...s,
      Lines: s.Lines.map( l => ({
        ...l,
        quantity: Number( l.quantity ),
        picked: Number( l.picked ),
        makesPieces: makesPieces( l.Product ),
        ready: readyCount[`${s.id}:${l.productId}`] ?? 0,
        onHand: onHandByProductId.get( l.productId ) ?? null,   // null: Stock not tracked
      }) ),
    }) ),
    itemCount: lines.length,
    unitCount: lines.reduce( (n, l) => n + Number( l.quantity ?? 0 ), 0 ),
    lines: lines.map( l => ({...l, phaseCounts: phaseCountsByProductId[l.productId] ?? {}, stock: stockFor( l )}) ),
  }
}

// Same grouped-count pattern customer.js's readCustomerOrders()/
// readCustomers() already use for itemCount, rather than an eager
// include through the belongsToMany association.
export async function readOrders()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  // All at once - the fulfillments are every Order's, so they needn't
  // wait for the Orders' ids
  const [orders, fulfillments] = await Promise.all( [
    Order.findAll( {
      include: [
        {model: Person, as: 'Customer', attributes: CUSTOMER_NAME_ATTRIBUTES},
        {model: GroutingDay, attributes: ['id', 'date']},
        {model: ChannelOrder, attributes: ['id', 'channel', 'externalOrderId', 'shippingMethod'], through: {attributes: []}},
      ],
      order: [['createdOn', 'DESC']],
    } ),
    allFulfillments(),
  ] )

  return orders.map( o => {
    const {lines, fulfillment} = fulfillments( o.id )

    return withAtRisk( {
      ...o.toJSON(),
      itemCount: lines.length,
      unitCount: lines.reduce( (n, l) => n + Number( l.quantity ?? 0 ), 0 ),
      packedOn: fulfillment.packedOn,
      completedOn: fulfillment.completedOn,
      fulfillmentStatus: fulfillment.status,
    } )
  } )
}

// Every Order not yet fully shipped, for the Pipeline page: its customer,
// ship-by date, and what's still to ship of each product - its quantity
// less what handed-off Shipments carried (an Order with nothing left, or
// no products, isn't listed). -> {orders: [{id, createdOn, Customer,
// shipDate, shipDateOrigin, fulfillmentStatus, lines: [{productId,
// quantity}]}], products: {id: {id, sku, name, type, units}}}
export async function readPipelineOrders()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const [orders, fulfillments] = await Promise.all( [
    Order.findAll( {include: {model: Person, as: 'Customer'}, order: [['id', 'ASC']]} ),
    allFulfillments(),
  ] )

  if( !orders.length )
    return {orders: [], products: {}}

  const result = []

  for( const o of orders )
  {
    const {lines, shipments, fulfillment} = fulfillments( o.id )

    if( fulfillment.status === 'shipped' )
      continue

    const shipped = {}

    for( const s of shipments.filter( s => s.handedOffAt ) )
      for( const l of s.Lines )
        shipped[l.productId] = (shipped[l.productId] ?? 0) + Number( l.quantity )

    const left = {}

    for( const l of lines )
      left[l.productId] = (left[l.productId] ?? 0) + Number( l.quantity ?? 0 )

    const remaining = Object.entries( left )
      .map( ([productId, quantity]) => ({productId: Number( productId ), quantity: Math.max( 0, quantity - (shipped[productId] ?? 0) ), ordered: quantity}) )
      .filter( l => l.quantity > 0 )

    if( !remaining.length )
      continue

    const json = o.toJSON()
    const ship = orderShipDate( json )

    result.push( {
      id: json.id,
      createdOn: json.createdOn,
      Customer: json.Customer,
      shipDate: ship.date,
      shipDateOrigin: ship.origin,
      fulfillmentStatus: fulfillment.status,
      orderedCount: Object.values( left ).reduce( (n, q) => n + q, 0 ),
      lines: remaining,
    } )
  }

  const productIds = [...new Set( result.flatMap( o => o.lines.map( l => l.productId ) ) )]
  const products = productIds.length ? await Product.findAll( {where: {id: productIds}, attributes: ['id', 'sku', 'name', 'type', 'units']} ) : []

  return {orders: result, products: Object.fromEntries( products.map( p => [p.id, p.toJSON()] ) )}
}
