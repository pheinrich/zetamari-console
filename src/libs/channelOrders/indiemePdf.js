import { find, linesBelow, rightOf, sameLine } from './pdfLayout.js'
import { cityStateZip, dateOnly, money, phone } from './text.js'

// IndieMe's invoice PDF ("indieme_112912.pdf", downloaded from the
// artist's IndieMe dashboard): the same order as the "New IndieMe
// Marketplace Store Order" email (see indieme.js), laid out as a
// printable invoice. Its INVOICE # is the email's ORDER #, so the two
// land on the same Channel Order.
//
//   INVOICE DATE / PAYMENT TYPE / INVOICE # / REQUESTED SHIP DATE,
//     each with its value to the right
//   FROM (the shop) and INVOICE TO (the buyer, with "Buyer #NNNNN")
//   Product | Unit Price | Qty. | Total - each line an italic "sku" and
//     the SKU, the description on the line(s) below; it runs over pages
//   SHIP TO, then "Total Quantity:", beside SUBTOTAL / SHIPPING /
//     DISCOUNT / PAYMENTS / TAX/INSURANCE / TOTAL
//   NOTES/COMMENTS:

export function isIndieMeInvoice( {items}, filename )
{
  if( /^indieme[\s_-]/i.test( filename ) )
    return true

  return !!(find( items, 'INVOICE #' ) && find( items, 'INVOICE TO' ) && find( items, /^Artist ID#/ ) && find( items, 'sku' ))
}

export function parseIndieMeInvoice( {items} )
{
  const labelled = label => rightOf( items, find( items, label ) )?.str ?? null

  const externalOrderId = labelled( 'INVOICE #' )

  if( !/^\d+$/.test( externalOrderId ?? '' ) )
    throw new Error( 'IndieMe invoice PDF has no INVOICE # - its layout may have changed' )

  const price = find( items, 'Unit Price' )
  const qty = find( items, 'Qty.' )
  const total = find( items, 'Total' )

  if( !price || !qty || !total )
    throw new Error( 'IndieMe invoice PDF has no Unit Price/Qty./Total columns - its layout may have changed' )

  // Columns by their headings' left edges; Total's figures are right-
  // aligned under it, so they start a little left of the heading.
  const qtyToTotal = (qty.x + total.x) / 2
  const inProduct = i => i.x < price.x - 10
  const column = i => i.x < price.x - 10 ? 'product' : i.x < qty.x - 10 ? 'price' : i.x < qtyToTotal ? 'qty' : 'total'

  const stop = i => i.str === 'SHIP TO' || /^Total Quantity:/.test( i.str )
  const lines = []
  let line = null

  for( const item of items )
  {
    if( stop( item ) )
      break

    if( item.str === 'sku' && inProduct( item ) )
    {
      const row = items.filter( i => i !== item && sameLine( i, item ) && i.x > item.x )
      const at = name => row.find( i => column( i ) === name )?.str ?? null

      line = {marker: item, sku: at( 'product' ), description: [], unitPrice: money( at( 'price' ) ), quantity: money( at( 'qty' ) )}
      lines.push( line )
    }
    else if( line && inProduct( item ) && !sameLine( item, line.marker ) )
      line.description.push( item.str )
  }

  if( !lines.length )
    throw new Error( 'IndieMe invoice PDF has no product lines - its layout may have changed' )

  // Every line read? The invoice counts its units.
  const totalQuantity = money( rightOf( items, find( items, 'Total Quantity:' ) )?.str )
  const counted = lines.reduce( (n, l) => n + (l.quantity ?? 0), 0 )

  if( totalQuantity != null && totalQuantity !== counted )
    throw new Error( `IndieMe invoice PDF lists ${totalQuantity} units but ${counted} were read from its lines - its layout may have changed` )

  const invoiceTo = find( items, 'INVOICE TO' )
  const shipToHeading = find( items, 'SHIP TO' )
  const billTo = addressBlock( invoiceTo ? linesBelow( items, invoiceTo ) : [] )
  const {externalId, ...shipTo} = shipToHeading ? addressBlock( linesBelow( items, shipToHeading, {stop} ) ) : billTo

  const notesHeading = find( items, 'NOTES/COMMENTS:' )
  const notes = notesHeading ? items.filter( i => i.page === notesHeading.page && i.y < notesHeading.y - 1 ).map( i => i.str ).join( ' ' ) : ''

  return {
    channel: 'indieme',
    externalOrderId,
    orderedOn: dateOnly( labelled( 'INVOICE DATE' ) ),
    requestedShipDate: labelled( 'REQUESTED SHIP DATE' ),
    paymentType: labelled( 'PAYMENT TYPE' ),
    buyer: {
      company: billTo.company,
      name: billTo.name,
      email: billTo.email,
      phone: billTo.phone,
      externalId: billTo.externalId,
    },
    shipTo,
    lines: lines.map( l => ({sku: l.sku, description: l.description.join( ' ' ) || null, unitPrice: l.unitPrice, quantity: l.quantity}) ),
    linesComplete: true,
    expectedLineCount: lines.length,
    subtotal: money( labelled( 'SUBTOTAL' ) ),
    shipping: money( labelled( 'SHIPPING' ) ),
    discount: money( labelled( 'DISCOUNT' ) ),
    tax: money( labelled( 'TAX/INSURANCE' ) ),
    commission: null,
    total: money( labelled( 'TOTAL' ) ),
    notes: notes || null,
  }
}

// An address block's lines: company, contact name, "Buyer #NNNNN" (bill-
// to only), street line(s) (with a stray trailing comma), "Akron, Ohio,
// 44311", phone, email.
function addressBlock( items )
{
  const block = {company: null, name: null, externalId: null, street1: null, street2: null, city: null, state: null, postalCode: null, country: null, phone: null, email: null}
  const plain = []

  for( const {str} of items )
  {
    const s = str.replace( /,$/, '' )
    let match

    if( (match = s.match( /^Buyer #(\d+)/ )) )
      block.externalId = match[1]
    else if( /^\S+@\S+\.\S+$/.test( s ) )
      block.email ??= s
    else if( /^[+(\d][\d\s().-]+$/.test( s ) && phone( s ) )
      block.phone ??= phone( s )
    else if( cityStateZip( s ) )
      Object.assign( block, cityStateZip( s ) )
    else
      plain.push( s )
  }

  // As in the email: company, contact name, then street lines.
  block.company = plain[0] ?? null
  block.name = plain[1] ?? null
  block.street1 = plain[2] ?? null
  block.street2 = plain[3] ?? null

  return block
}
