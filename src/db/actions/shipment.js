'use server'

import { unauthorized } from 'next/navigation'

import Order from '@/db/models/Order'
import Person from '@/db/models/Person'
import Product from '@/db/models/Product'
import Shipment, { ShipmentLine } from '@/db/models/Shipment'
import sequelize from '@/db/sequelize'
import * as shipments from '@/libs/shipments'
import { auth } from '@/libs/auth'
import { shipmentStep } from '@/utils/shipments'

// Shipments - see CONTEXT.md's Shipment entry; the rules are in
// libs/shipments.js. Each write returns {success, ...} or {error} a
// person can read.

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

// `fields`: {lines: [{productId, quantity}], transportMode, carrier,
// service, tracking, shipTo, notes}
export async function createShipment( orderId, fields )
{
  return run( async () => ({shipmentId: await shipments.createShipment( orderId, fields )}) )
}

export async function updateShipment( id, fields )
{
  return run( () => shipments.updateShipment( id, fields ) )
}

export async function deleteShipment( id )
{
  return run( () => shipments.deleteShipment( id ) )
}

// How much of one Shipment line has been picked -> {picked, step}
export async function setShipmentLinePicked( lineId, picked )
{
  return run( () => shipments.setLinePicked( lineId, picked ) )
}

// Marks a Shipment's `step` (by default its next) done at `at` (an ISO
// date-time; by default now), with any step before it -> {step}
export async function markShipment( id, step, at )
{
  return run( async () => ({step: await shipments.markShipment( id, step, at )}) )
}

// Each of `ids` in turn, as markShipment() - those that can't be marked
// are left as they were. -> {total, failed, failures: ['#12: reason']}
export async function markShipments( ids, step, at )
{
  return run( () => each( ids, id => shipments.markShipment( id, step, at ) ) )
}

// Each of `ids` in turn, as deleteShipment() - a packed one stays.
// -> {total, failed, failures}
export async function deleteShipments( ids )
{
  return run( () => each( ids, id => shipments.deleteShipment( id ) ) )
}

async function each( ids, work )
{
  const unique = [...new Set( (ids ?? []).map( Number ) )]
  const failures = []

  for( const id of unique )
  {
    try
    {
      await work( id )
    }
    catch( error )
    {
      failures.push( `#${id}: ${error.message}` )
    }
  }

  return {total: unique.length, failed: failures.length, failures}
}

export async function revertShipment( id )
{
  return run( async () => ({step: await shipments.revertShipment( id )}) )
}

// Every Shipment with its Order's customer and its products, for the
// Shipments list - each with its current `step`.
export async function readShipments()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  // Only what the list shows and checks (see whyNotMark()), read as plain
  // rows - Shipments and their lines separately, so neither join fans
  // out: with thousands of Shipments, building a Sequelize instance per
  // joined row (and sending every customer's whole record) made this page
  // slow to load.
  const [rows, lines] = await Promise.all( [
    Shipment.findAll( {
      attributes: ['id', 'orderId', 'transportMode', 'carrier', 'service', 'tracking', 'createdOn', 'pickedAt', 'packedAt', 'documentedAt', 'handedOffAt'],
      include: {model: Order, attributes: ['id'], include: {model: Person, as: 'Customer', attributes: ['id', 'company', 'firstName', 'lastName', 'email', 'phone']}},
      order: [['id', 'DESC']],
      raw: true,
      nest: true,
    } ),
    ShipmentLine.findAll( {
      attributes: ['id', 'shipmentId', 'productId', 'quantity', 'picked'],
      include: {model: Product, attributes: ['id', 'sku']},
      order: [['id', 'ASC']],
      raw: true,
      nest: true,
    } ),
  ] )

  const linesByShipmentId = {}

  for( const l of lines )
    (linesByShipmentId[l.shipmentId] ??= []).push( {...l, quantity: Number( l.quantity ), picked: Number( l.picked )} )

  return rows.map( s => ({
    ...s,
    Order: {...s.Order, Customer: s.Order.Customer?.id == null ? null : s.Order.Customer},
    step: shipmentStep( s ),
    Lines: linesByShipmentId[s.id] ?? [],
  }) )
}
