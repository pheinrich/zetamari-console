// Shipment facts shared by server and browser - see CONTEXT.md's
// Shipment entry. The database rules are in libs/shipments.js.

export const TRANSPORT_MODES = ['carrier pickup', 'drop-off', 'will call', 'delivery']

// The modes a carrier moves - only these take a carrier, service and
// tracking number.
export const CARRIER_MODES = new Set( ['carrier pickup', 'drop-off'] )

const CARRIER = /^(USPS|UPS|FedEx|DHL)\b/i

// The carrier a channel's shipping method starts with ("UPS" of "UPS
// Ground (2-7 days)"), as written there; null if it names none of these.
export function carrierOf( method )
{
  return method?.trim().match( CARRIER )?.[1] ?? null
}

export const TRANSPORT_MODE_LABELS = {
  'carrier pickup': 'Carrier pickup',
  'drop-off': 'Drop-off',
  'will call': 'Will call',
  delivery: 'Delivery',
}

// A Shipment's steps, in order, each with the column recording when it
// was done. Its current step is the first not yet done; after the last
// it's 'Done'.
export const SHIPMENT_STEPS = [
  {step: 'Picking', doneAt: 'pickedAt', action: 'Picked'},
  {step: 'Packing', doneAt: 'packedAt', action: 'Packed'},
  {step: 'Paperwork', doneAt: 'documentedAt', action: 'Paperwork done'},
  {step: 'Hand-off', doneAt: 'handedOffAt', action: 'Handed off'},
]

export const STEP_COLORS = {Picking: 'warning', Packing: 'info', Paperwork: 'primary', 'Hand-off': 'secondary', Done: 'success'}

export function shipmentStep( shipment )
{
  return SHIPMENT_STEPS.find( s => !shipment[s.doneAt] )?.step ?? 'Done'
}

// The steps a Shipment can be marked as done in one go - every one after
// Picking, which is done line by line.
export const MARKABLE_STEPS = SHIPMENT_STEPS.slice( 1 )

// Why `shipment` can't be marked as having done `step` (with every step
// before it not yet done), or null if it can: something on it must be
// picked (packing trims it to that - libs/shipments.js), it mustn't be
// past that step already, and - when that takes it through Paperwork -
// have a transport mode, and a carrier for the carrier modes. The server
// checks the same (libs/shipments.js's markShipment()).
export function whyNotMark( shipment, step )
{
  const target = SHIPMENT_STEPS.findIndex( s => s.step === step )

  if( target < 1 )
    return 'Picking is done by checking off its products'

  if( shipment[SHIPMENT_STEPS[target].doneAt] )
    return `Already ${SHIPMENT_STEPS[target].action.toLowerCase()}`

  if( !shipment.pickedAt && !(shipment.Lines ?? []).some( l => Number( l.picked ) > 0 ) )
    return 'Nothing has been picked yet'

  if( target >= 2 && !shipment.documentedAt )
  {
    if( !shipment.transportMode )
      return 'Choose how it travels first'

    if( CARRIER_MODES.has( shipment.transportMode ) && !shipment.carrier )
      return 'Enter the carrier first'
  }

  return null
}

// The latest a Shipment's steps were done, as a Date; null if none were.
export function lastDoneAt( shipment )
{
  const times = SHIPMENT_STEPS.map( s => shipment[s.doneAt] ).filter( Boolean ).map( at => new Date( at ).getTime() )

  return times.length ? new Date( Math.max( ...times ) ) : null
}

const day = at => at ? new Date( at ).toISOString().slice( 0, 10 ) : null

// An Order's fulfillment, from its lines ([{productId, quantity}]) and
// Shipments (each with its Lines): how much of each product is already
// on a Shipment (`allocated`, productId -> quantity), how many units
// aren't on any (`unallocated`), and when the whole
// Order was packed and shipped - the latest such Shipment's date, once
// every line is covered by Shipments that far along; null until then.
// `status` is 'shipped', 'partly shipped' (some Shipment handed off),
// 'in fulfillment' (Shipments, none handed off yet) or null.
export function orderFulfillment( lines, shipments )
{
  const ordered = {}   // a product can have several lines
  const allocated = {}

  for( const l of lines )
    ordered[l.productId] = (ordered[l.productId] ?? 0) + Number( l.quantity )

  for( const s of shipments )
    for( const l of s.Lines ?? [] )
      allocated[l.productId] = (allocated[l.productId] ?? 0) + Number( l.quantity )

  const dateWhenAll = doneAt => {
    const done = shipments.filter( s => s[doneAt] )
    const covered = {}

    for( const s of done )
      for( const l of s.Lines ?? [] )
        covered[l.productId] = (covered[l.productId] ?? 0) + Number( l.quantity )

    const all = lines.length > 0 && Object.entries( ordered ).every( ([productId, quantity]) => (covered[productId] ?? 0) >= quantity )

    return all ? day( Math.max( ...done.map( s => new Date( s[doneAt] ).getTime() ) ) ) : null
  }

  const packedOn = dateWhenAll( 'packedAt' )
  const completedOn = dateWhenAll( 'handedOffAt' )

  const status = completedOn ? 'shipped'
    : shipments.some( s => s.handedOffAt ) ? 'partly shipped'
      : shipments.length ? 'in fulfillment'
        : null

  const unallocated = Object.entries( ordered ).reduce( (n, [productId, quantity]) => n + Math.max( 0, quantity - (allocated[productId] ?? 0) ), 0 )

  return {allocated, unallocated, packedOn, completedOn, status}
}

// A ship-to (ChannelOrder.shipTo's shape) as display lines.
export function addressLines( a )
{
  if( !a )
    return []

  return [
    a.company,
    a.name,
    a.street1,
    a.street2,
    [[a.city, a.state].filter( Boolean ).join( ', ' ), a.postalCode].filter( Boolean ).join( ' ' ),
    a.country,
  ].filter( Boolean )
}
