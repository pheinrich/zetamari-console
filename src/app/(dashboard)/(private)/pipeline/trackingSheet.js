import { getPhaseSequence } from '@/libs/pieceScheduling'
import { customerDisplayName } from '@/utils/customerName'

// What goes on the Plan tab's tracking sheets: the Pieces that still have
// to go through one phase, gathered into rows of what's made alike.

// A bare frame, sold without any mosaic: only its ball chain is glued, which
// the Gluing sheet leaves out. Only its SKU says so: these have
// no product type, and so the finished goods' phases.
const isBareFrame = product => /^MS/.test( product?.sku ?? '' )

// A grout kit has the kits' phases, but nothing to cut
const isGroutKit = product => /^MKG/.test( product?.sku ?? '' )

// The frame a product is built on, read from its SKU as finished goods
// don't list theirs in their materials: 'ZMOv2228-TealDp', the kit
// 'MKMOv2228-TealDp' and the bare frame 'MSMOv2228' are all 'Ov2228',
// and 'ZPRe46-Frost' and 'MSPRe46' both 'PRe46'.
export function sizeOf( product )
{
  const base = (product?.sku ?? '').split( '-' )[0]

  return base.replace( /^(Z|MK|MS)M(?=[A-Z][a-z])/, '' ).replace( /^(Z|MK|MS)(?=P[A-Z][a-z])/, '' ) || '—'
}

export const SHEETS = {
  CNC: {
    rowOf: piece => ({id: sizeOf( piece.Product ), size: sizeOf( piece.Product )}),
    skips: isGroutKit,
  },
  Gluing: {
    rowOf: piece => ({id: piece.productId, name: piece.Product?.name, sku: piece.Product?.sku}),
    skips: isBareFrame,
  },
}

// Whether a sheet has the substrates students make their pieces on in
// classes. The Gluing sheet never does, as they're bare frames.
export const STUDENTS = {none: 'No Students', only: 'Students Only', all: 'All'}

export const studentsOn = ({sheet, students}) => 'Gluing' === sheet ? 'none' : STUDENTS[students] ? students : 'all'

export function forStudents( pieces, plan )
{
  const students = studentsOn( plan )

  return 'all' === students ? pieces : pieces.filter( p => p.forClass === ('only' === students) )
}

// The rows of a phase's sheet: each with `pieces`, those not yet through
// the phase (in it, or not there yet), soonest due first and an Order's
// together, and `due`, the soonest date among them.
export function trackingRows( pieces, phase )
{
  const {rowOf, skips} = SHEETS[phase]
  const rows = new Map()

  for( const p of pieces )
  {
    const sequence = getPhaseSequence( p.Product )

    if( skips( p.Product ) || !sequence.includes( phase ) || sequence.indexOf( p.phase ) > sequence.indexOf( phase ) )
      continue

    const row = rowOf( p )

    rows.has( row.id ) ? rows.get( row.id ).pieces.push( p ) : rows.set( row.id, {...row, pieces: [p]} )
  }

  for( const row of rows.values() )
  {
    row.pieces.sort( byDue )
    row.due = row.pieces[0].Order.shipDate
  }

  return [...rows.values()].sort( (a, b) => (a.size ?? a.sku ?? '').localeCompare( b.size ?? b.sku ?? '', undefined, {numeric: true} ) )
}

const byDue = (a, b) => (a.Order.shipDate ?? '9999').localeCompare( b.Order.shipDate ?? '9999' ) || a.orderId - b.orderId || a.id - b.id

// Whose a Piece is; 0 for an Order with no customer
export const customerIdOf = piece => piece.Order.customerId ?? 0

// The customers with Pieces on a sheet, most first: [{id, name, count}]
export function sheetCustomers( rows )
{
  const customers = new Map()

  for( const p of rows.flatMap( r => r.pieces ) )
  {
    const id = customerIdOf( p )
    const customer = customers.get( id ) ?? {id, name: p.Order.Customer ? customerDisplayName( p.Order.Customer ) : 'No customer', count: 0}

    customer.count++
    customers.set( id, customer )
  }

  return [...customers.values()].sort( (a, b) => b.count - a.count || a.name.localeCompare( b.name ) )
}

// '2026-12-02' -> '12/2'
export const monthDay = date => date ? date.split( '-' ).slice( 1 ).map( Number ).join( '/' ) : null
