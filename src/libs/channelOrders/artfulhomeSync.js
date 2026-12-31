import { Op } from 'sequelize'

import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import ChannelSync from '@/db/models/ChannelSync'
import Order from '@/db/models/Order'
import Person from '@/db/models/Person'
import Shipment from '@/db/models/Shipment'
import sequelize from '@/db/sequelize'
import { ArtfulHomeRefusal, artfulHomeConfigured, fetchArtfulHomeOrders } from '@/libs/channelOrders/artfulhomeApi'
import { canSendEmail, sendEmail } from '@/libs/email'

// Keeps Artful Home's Channel Orders up to date from Artist Center, one way:
// nothing is ever changed there. Run when one of its order emails arrives (for
// that order), and once a day for the newest (/api/cron/artful-home).
//
// It fills blanks and records where each order stands. Ship dates are Artful
// Home's to say: an open Order's promised date is made to match, whoever
// entered it, and artfulHomeReport() says so until someone has seen it. Orders
// still come in by email alone; one with no email is reported as missing.
//
// Artful Home is asked gently: one request at a time across the whole
// console, GAP_MS apart and at most MAX_PER_DAY, and not at all once it has
// refused us, until someone turns the sync back on.

const CHANNEL = 'artfulhome'
const GAP_MS = 5_000
const MAX_WAIT_MS = 10_000   // a check has to fit in the 60 seconds Vercel gives it
const MAX_PER_DAY = 60
const MISSING_DAYS = 60   // older orders may predate the console
const SHIPPED_DAYS = 14   // how long a shipped order is reported for

const AT_ONCE = 5   // the database pool's size

const OPEN = ['new', 'committed', 'partially shipped']

const daysAgo = n => new Date( Date.now() - n * 86_400_000 ).toISOString().slice( 0, 10 )

export async function artfulHomeSyncState()
{
  const sync = await ChannelSync.findByPk( CHANNEL )

  return {configured: artfulHomeConfigured(), enabled: Boolean( sync?.enabled ), checkedAt: sync?.checkedAt?.toISOString() ?? null, error: sync?.error ?? null}
}

export async function setArtfulHomeSync( enabled, personId )
{
  if( enabled && !artfulHomeConfigured() )
    throw new Error( 'The Artful Home sign-in isn\'t set on this server' )

  await ChannelSync.upsert( {channel: CHANNEL, enabled, ...(enabled && {enabledById: personId, error: null})} )
}

// Checks one order by PO number, or without one the newest -> {checked},
// {skipped: true} when it's off, or {error}
export async function syncArtfulHome( ref = null )
{
  if( !(await ChannelSync.findByPk( CHANNEL ))?.enabled )
    return {skipped: true}

  try
  {
    const found = await fetchArtfulHomeOrders( {ref, takeTurn} )
    const unknown = await applyOrders( found )

    await ChannelSync.update( {error: null, ...(!ref && {
      checkedAt: new Date(),
      missing: unknown.filter( o => o.status !== 'canceled' && o.orderedOn >= daysAgo( MISSING_DAYS ) ).map( ({ref, orderedOn, status}) => ({ref, orderedOn, status}) ),
    })}, {where: {channel: CHANNEL}} )

    return {checked: found.length}
  }
  catch( error )
  {
    const refused = error instanceof ArtfulHomeRefusal

    await ChannelSync.update( {error: error.message.slice( 0, 1000 ), ...(refused && {enabled: false})}, {where: {channel: CHANNEL}} )

    if( refused )
      await tellWhoTurnedItOn( error.message )

    return {error: error.message}
  }
}

// Waits for this request's turn. Turns are handed out by the ChannelSync row,
// so that checks running at once on different servers share one queue.
async function takeTurn()
{
  const wait = await sequelize.transaction( async transaction => {
    const sync = await ChannelSync.findByPk( CHANNEL, {transaction, lock: transaction.LOCK.UPDATE} )
    const now = Date.now()
    const today = new Date( now ).toISOString().slice( 0, 10 )
    const count = sync?.requestDay === today ? sync.requestCount : 0
    const at = Math.max( now, sync?.nextRequestAt?.getTime() ?? 0 )

    if( !sync?.enabled )
      throw new Error( 'The Artful Home sync was turned off' )

    if( count >= MAX_PER_DAY )
      throw new Error( `Reached the day's limit of ${MAX_PER_DAY} requests to Artful Home` )

    if( at - now > MAX_WAIT_MS )
      throw new Error( 'Too many Artful Home checks are waiting - the next daily check will catch up' )

    await sync.update( {nextRequestAt: new Date( at + GAP_MS ), requestDay: today, requestCount: count + 1}, {transaction} )

    return at - now
  } )

  if( wait > 0 )
    await new Promise( resolve => setTimeout( resolve, wait ) )
}

// Applies each to its Channel Order -> those that have none
export async function applyOrders( found )
{
  const channelOrders = await ChannelOrder.findAll( {where: {channel: CHANNEL, externalOrderId: found.map( o => o.ref )}} )
  const byRef = new Map( channelOrders.map( c => [c.externalOrderId, c] ) )

  const known = found.filter( o => byRef.has( o.ref ) )

  // A few at a time: one by one, a hundred could outlast the time we have
  for( let i = 0; i < known.length; i += AT_ONCE )
    await Promise.all( known.slice( i, i + AT_ONCE ).map( o => applyOrder( byRef.get( o.ref ), o ) ) )

  await followShipDates( channelOrders.filter( c => c.status === 'accepted' ).map( c => c.id ) )

  return found.filter( o => !byRef.has( o.ref ) )
}

async function applyOrder( channelOrder, found )
{
  const isNew = channelOrder.status === 'new'

  channelOrder.set( {
    channelStatus: found.status,
    channelShipDate: found.shipDate,
    channelShippedOn: found.shippedOn,
    shippingMethod: channelOrder.shippingMethod ?? found.shippingMethod,
    shipTo: channelOrder.shipTo ?? found.shipTo,

    // The promised date offered on accepting it. Until then no one has
    // settled on one, so it follows Artful Home's.
    requestedShipDate: isNew ? found.shipDate ?? channelOrder.requestedShipDate : channelOrder.requestedShipDate ?? found.shipDate,
  } )

  await channelOrder.save()   // sends nothing when nothing changed

  // Its own prices are surer than our table of them (artfulhomePrices.js)
  if( isNew )
    for( const {sku, unitPrice} of found.lines )
      if( sku && unitPrice !== null )
        await ChannelOrderLine.update( {unitPrice}, {where: {channelOrderId: channelOrder.id, sku}} )
}

// Makes the promised dates of these Channel Orders' Orders Artful Home's. An
// Order combined from several has the earliest of those still to ship.
async function followShipDates( channelOrderIds )
{
  const links = await ChannelOrderOrder.findAll( {where: {channelOrderId: channelOrderIds}} )

  const orders = await Order.findAll( {
    where: {id: links.map( l => l.orderId )},
    include: [{model: ChannelOrder, attributes: ['channelShipDate'], through: {attributes: []}, where: {channel: CHANNEL, channelStatus: OPEN, channelShipDate: {[Op.ne]: null}}}],
  } )

  for( const order of orders )
  {
    const due = order.ChannelOrders.map( c => c.channelShipDate ).sort()[0]

    if( order.promisedDate === due )
      continue

    // Changed twice before anyone looked: they last saw the first date
    const was = order.promisedDateWas ?? order.promisedDate

    await order.update( {promisedDate: due, promisedDateOrigin: 'explicit', promisedDateWas: was === due ? null : was, scheduleStale: true} )
  }
}

// What needs a person -> {dates, shipped, canceled, missing}: Orders whose
// promised date was changed to follow Artful Home's; Orders it says have
// shipped lately, or were canceled, that have nothing handed off here; and its
// recent orders the console doesn't have. Counted in the menu's Parsed bubble.
export async function artfulHomeReport()
{
  const sync = await ChannelSync.findByPk( CHANNEL )

  if( !sync )
    return {dates: [], shipped: [], canceled: [], missing: []}

  const channelOrders = await ChannelOrder.findAll( {
    attributes: ['id', 'externalOrderId', 'channelStatus', 'channelShippedOn'],
    where: {channel: CHANNEL, status: 'accepted', [Op.or]: [
      {'$Orders.promisedDateWas$': {[Op.ne]: null}},
      {channelStatus: 'canceled'},
      {channelStatus: 'shipped', channelShippedOn: {[Op.gte]: daysAgo( SHIPPED_DAYS )}},
    ]},
    include: [{model: Order, attributes: ['id', 'promisedDate', 'promisedDateWas'], through: {attributes: []}}],
    order: [['id', 'ASC']],
  } )

  const orderIds = channelOrders.flatMap( c => c.Orders.map( o => o.id ) )
  const handedOff = new Set( orderIds.length ? (await Shipment.findAll( {attributes: ['orderId'], where: {orderId: orderIds, handedOffAt: {[Op.ne]: null}}, raw: true} )).map( s => s.orderId ) : [] )

  const rows = channelOrders.flatMap( c => c.Orders.filter( o => !handedOff.has( o.id ) ).map( o => ({
    orderId: o.id, channelOrderId: c.id, ref: c.externalOrderId, status: c.channelStatus, promisedDate: o.promisedDate, promisedDateWas: o.promisedDateWas, shippedOn: c.channelShippedOn,
  }) ) )

  // An order missed at the last check may have come in since
  const missing = sync.missing ?? []
  const arrived = new Set( missing.length ? (await ChannelOrder.findAll( {attributes: ['externalOrderId'], where: {channel: CHANNEL, externalOrderId: missing.map( m => m.ref )}, raw: true} )).map( c => c.externalOrderId ) : [] )

  // Each Order once, even one combined from several of theirs. A date is no
  // longer news once the order has shipped or been canceled.
  const once = list => list.filter( (r, i) => list.findIndex( x => x.orderId === r.orderId ) === i )

  return {
    dates: once( rows.filter( r => r.promisedDateWas && OPEN.includes( r.status ) ) ),
    shipped: rows.filter( r => r.status === 'shipped' ),
    canceled: rows.filter( r => r.status === 'canceled' ),
    missing: missing.filter( m => !arrived.has( m.ref ) ),
  }
}

// Someone has seen that these Orders' promised dates changed
export async function acknowledgeArtfulHomeDates( orderIds )
{
  await Order.update( {promisedDateWas: null}, {where: {id: orderIds}} )
}

async function tellWhoTurnedItOn( reason )
{
  try
  {
    const sync = await ChannelSync.findByPk( CHANNEL, {include: [{model: Person, as: 'EnabledBy'}]} )
    const to = sync?.EnabledBy?.email

    if( to && canSendEmail() )
      await sendEmail( {
        to,
        subject: 'The Artful Home sync has stopped',
        text: `${reason}\n\nThe console won't contact Artful Home again until you turn the sync back on in Settings. Its orders still arrive by email in the meantime.`,
      } )
  }
  catch( error )
  {
    console.error( 'Couldn\'t email that the Artful Home sync stopped:', error.message )
  }
}
