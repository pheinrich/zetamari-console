import BasicEvent from '@/db/models/BasicEvent'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Person from '@/db/models/Person'
import { localDate } from '@/libs/channelOrders/classSeats'
import { classDay, saleOf } from '@/libs/classSubstrates'
import { qboQuery } from '@/libs/quickbooks'
import { isVoided } from '@/libs/quickbooksDocs'
import { customerDisplayName, personName } from '@/utils/customerName'

// The QuickBooks invoices of class seats entered by hand, whose classes are
// invoiced in QuickBooks itself. A class invoice is due on the class's first
// day, so they're found by asking QuickBooks for what's due then: once a
// day (api/cron/quickbooks), when a seat is added, or from the class page's
// "Check QuickBooks" button. It only reads.

const isClassInvoice = invoice => !isVoided( invoice ) && (invoice.Line ?? []).some( l => /^Classes:(?!Upgrades)/.test( l.SalesItemLineDetail?.ItemRef?.name ?? '' ) )

const key = name => (name ?? '').toLowerCase().replace( /\s+/g, ' ' ).trim()

// What a seat's invoice could be under: its own name, less any note such as
// "(Guest 1)", and its customer's
const namesOf = seat => [
  [seat.firstName, seat.lastName].filter( Boolean ).join( ' ' ).replace( /\(.*?\)/g, '' ),
  seat.Customer && personName( seat.Customer ),
  seat.Customer && customerDisplayName( seat.Customer ),
].map( key ).filter( n => n.includes( ' ' ) )   // a first name alone is too little to go by

// The invoice's customer is the student, or one of its lines names them. Not
// by email: some customers share one.
function isFor( invoice, names )
{
  const said = invoice.Line.map( l => key( l.Description ) )

  return names.some( n => key( invoice.CustomerRef?.name ) === n || said.some( text => text.includes( n ) ) )
}

// Links seats entered by hand in upcoming classes, with no invoice yet, to
// theirs, where exactly one fits: all of them, or `where`'s. -> {checked,
// found: [{seatId, docNumber}]}
export async function linkClassInvoices( where = {} )
{
  const all = await LiveClassAttendee.findAll( {
    where: {...where, status: 'enrolled', channelOrderLineId: null, qboInvoiceId: null},
    include: [{model: Person, as: 'Customer'}, {model: LiveClass, include: [{model: BasicEvent, attributes: ['startDatetime']}]}],
  } )

  const upcoming = all.filter( s => (classDay( s.LiveClass ) ?? '') >= localDate( Date.now() ) )

  // One whose sale came through a channel is billed on that sale's invoice
  const sales = await Promise.all( upcoming.map( s => saleOf( s ) ) )
  const seats = upcoming.filter( (s, i) => !sales[i] )
  const days = [...new Set( seats.map( s => classDay( s.LiveClass ) ) )]
  const due = new Map( await Promise.all( days.map( async day => [day, (await qboQuery( 'Invoice', `SELECT * FROM Invoice WHERE DueDate = '${day}' MAXRESULTS 1000` )).filter( isClassInvoice )] ) ) )
  const found = []

  for( const seat of seats )
  {
    const names = namesOf( seat )
    const matches = due.get( classDay( seat.LiveClass ) ).filter( i => isFor( i, names ) )

    if( matches.length !== 1 )
      continue

    const docNumber = matches[0].DocNumber ?? matches[0].Id
    const [linked] = await LiveClassAttendee.update( {qboInvoiceId: matches[0].Id, qboInvoiceNumber: docNumber}, {where: {id: seat.id, qboInvoiceId: null}} )

    if( linked )
      found.push( {seatId: seat.id, docNumber} )
  }

  return {checked: seats.length, found}
}

// Links a hand-entered seat to the invoice with that number (blank for
// none), as when it's for a class they've moved from. Throws if QuickBooks
// has no such invoice.
export async function setSeatInvoice( id, docNumber )
{
  const number = docNumber?.trim() || null
  const seat = await LiveClassAttendee.findByPk( id )

  if( !seat )
    throw new Error( 'That attendee is no longer in this class' )

  if( seat.channelOrderLineId )
    throw new Error( 'This seat is billed on the sale it was enrolled from' )

  if( number === seat.qboInvoiceNumber )
    return

  if( !number )
    return void await seat.update( {qboInvoiceId: null, qboInvoiceNumber: null} )

  if( !/^[\w-]{1,21}$/.test( number ) )
    throw new Error( `"${number}" isn't an invoice number` )

  const invoices = (await qboQuery( 'Invoice', `SELECT * FROM Invoice WHERE DocNumber = '${number}'` )).filter( i => !isVoided( i ) )

  if( invoices.length !== 1 )
    throw new Error( invoices.length ? `QuickBooks has ${invoices.length} invoices numbered ${number}` : `QuickBooks has no invoice ${number}` )

  await seat.update( {qboInvoiceId: invoices[0].Id, qboInvoiceNumber: number} )
}
