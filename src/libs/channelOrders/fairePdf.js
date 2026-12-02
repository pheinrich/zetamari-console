import { find, sameLine } from './pdfLayout.js'
import { cityStateZip, dateOnly, money, phone } from './text.js'

// Faire's packing slip PDF ("Faire_Packing_Slip_EP5P53WZB9.pdf", from
// the order's page in the Brand Portal): unlike the new-order email (see
// faire.js) it lists every line. The order is completed from Faire's API
// as the email is (see ingest.js), which also fills in what the slip
// can't be trusted for.
//
//   From | Ship To | Order # / Order Date / Ship Date   (three columns)
//   SKU | Item | Qty. | WSP | Subtotal - each line's SKU and item
//     wrapped over as many lines as they need, "SRP $…" under the WSP;
//     it runs over pages, ending in "Item Subtotals", the units and $
//
// Some of the slip's embedded fonts carry a broken character map: the
// text extracted from them is scrambled ("Wind DUifW GalleU\" for "Wind
// Drift Gallery" - r, t, o, s, w, y come out as U, W, R, V, Z, \, which
// can't be undone since real capitals come out the same). Which fonts
// are affected varies by slip, so nothing is read by its labels - only
// by position - and text in a font is used only when that font is known
// to read true: the table headings' font, or the From block's when it
// reads "Zetamari Mosaic Artworks". The inch mark comes out as "ý" even
// in the good fonts.

const SHOP = 'Zetamari Mosaic Artworks'

const FILENAME = /^Faire[\s_-]*Packing[\s_-]*Slip[\s_-]*([A-Z0-9]+)(?:\s*\(\d+\))?\.pdf$/i

const ORDER_ID = /^[A-Z0-9]{8,12}$/

const inches = s => s.replace( /ý/g, '"' )

export function isFaireSlip( {items}, filename )
{
  if( FILENAME.test( filename ) )
    return true

  return !!(find( items, 'SKU' ) && find( items, 'Item' ) && find( items, 'Qty.' ) && find( items, 'WSP' ) && find( items, /^SRP \$/ ))
}

export function parseFaireSlip( {items}, filename )
{
  const heads = Object.fromEntries( ['SKU', 'Item', 'Qty.', 'WSP', 'Subtotal'].map( h => [h, find( items, h )] ) )

  if( Object.values( heads ).some( h => !h ) )
    throw new Error( 'Faire packing slip has no SKU/Item/Qty./WSP/Subtotal columns - its layout may have changed' )

  const {SKU: skuHead, Item: itemHead, 'Qty.': qtyHead, WSP: wspHead, Subtotal: subHead} = heads
  const goodFonts = new Set( Object.values( heads ).map( h => h.font ) )

  // The header: three columns of a label (unreadable, maybe) and values
  // above the table, plus the slip's title.
  const columns = headerColumns( items.filter( i => i.page === skuHead.page && i.y > skuHead.y + 5 ) )
  const orderColumn = columns.find( c => c.some( i => dateOnly( i.str ) ) )
  const [fromColumn, shipToColumn] = columns.filter( c => c !== orderColumn && c.length >= 2 )

  if( !orderColumn || !shipToColumn )
    throw new Error( 'Faire packing slip has no Ship To and Order # columns above its table - its layout may have changed' )

  const fromValue = fromColumn?.[1]

  if( fromValue?.str.toLowerCase() === SHOP.toLowerCase() )
    goodFonts.add( fromValue.font )

  const readable = item => item && goodFonts.has( item.font ) ? inches( item.str ) : null

  const externalOrderId = orderId( orderColumn, filename, goodFonts )
  const dates = orderColumn.filter( i => dateOnly( i.str ) )

  // Ship To: its label, the retailer, street line(s), city/state/ZIP,
  // country, "Tel: …".
  const [, nameItem, ...addressItems] = shipToColumn
  const address = addressItems.map( i => inches( i.str ) )
  const tel = address.find( s => /^Tel:/i.test( s ) )
  const cityAt = address.findIndex( s => cityStateZip( s ) )
  const streets = (cityAt >= 0 ? address.slice( 0, cityAt ) : address).filter( s => s !== tel )

  const shipTo = {
    name: readable( nameItem ),
    company: null,
    street1: streets[0] ?? null,
    street2: streets[1] ?? null,
    ...(cityAt >= 0 ? cityStateZip( address[cityAt] ) : {city: null, state: null, postalCode: null}),
    country: cityAt >= 0 && address[cityAt + 1] !== tel ? address[cityAt + 1] ?? null : null,
    phone: tel ? phone( tel.replace( /^Tel:\s*/i, '' ) ) : null,
    email: null,
  }

  const lines = tableLines( items, {skuHead, itemHead, qtyHead, wspHead, subHead} )

  if( !lines.rows.length )
    throw new Error( 'Faire packing slip has no item lines - its layout may have changed' )

  const counted = lines.rows.reduce( (n, l) => n + l.quantity, 0 )

  if( lines.totalUnits != null && lines.totalUnits !== counted )
    throw new Error( `Faire packing slip lists ${lines.totalUnits} units but ${counted} were read from its lines - its layout may have changed` )

  return {
    channel: 'faire',
    externalOrderId,
    orderedOn: dateOnly( dates[0]?.str ),
    requestedShipDate: dates[1]?.str ?? null,
    paymentType: null,
    buyer: {company: shipTo.name, name: null, email: null, phone: shipTo.phone, externalId: null},
    shipTo,
    lines: lines.rows,
    linesComplete: true,
    expectedLineCount: lines.rows.length,
    subtotal: Math.round( lines.rows.reduce( (sum, l) => sum + (l.unitPrice ?? 0) * l.quantity, 0 ) * 100 ) / 100,
    shipping: null,
    discount: null,
    tax: null,
    commission: null,
    total: null,
    notes: null,
  }
}

// Header items grouped into left-aligned columns (left to right), each
// top to bottom.
function headerColumns( items )
{
  const columns = []

  for( const item of [...items].sort( (a, b) => a.x - b.x ) )
  {
    const column = columns.find( c => Math.abs( c[0].x - item.x ) <= 4 )

    if( column )
      column.push( item )
    else
      columns.push( [item] )
  }

  return columns.map( c => c.sort( (a, b) => b.y - a.y ) )
}

// The order number: the file's name carries it, and the Order # column
// does - in a font that may not read true, so it only counts against
// the name when it does.
function orderId( column, filename, goodFonts )
{
  const fromName = filename.match( FILENAME )?.[1]?.toUpperCase() ?? null
  const item = column.find( i => ORDER_ID.test( i.str ) )
  const fromText = item?.str ?? null

  if( fromName && fromText && goodFonts.has( item.font ) && fromName !== fromText )
    throw new Error( `Faire packing slip is for order ${fromText}, but its file is named for ${fromName}` )

  const id = fromName ?? fromText

  if( !id )
    throw new Error( 'Faire packing slip has no order number - its layout may have changed' )

  return id
}

// The item lines, by column. A row starts at its quantity; its SKU and
// item text wrap down until the next quantity - the next row's, or the
// "Item Subtotals" row's (which has no WSP, and gives the total units).
function tableLines( items, {skuHead, itemHead, qtyHead, wspHead, subHead} )
{
  const column = i =>
    i.x < skuHead.x - 5 ? null
      : i.x < itemHead.x - 3 ? 'sku'
        : i.x < qtyHead.x - 5 ? 'item'
          : i.x < wspHead.x - 3 ? 'qty'
            : i.x < subHead.x - 20 ? 'wsp'
              : 'subtotal'

  const table = items.filter( i => i.page > skuHead.page || (i.page === skuHead.page && i.y < skuHead.y - 2) )
  const quantities = table.filter( i => column( i ) === 'qty' && /^\d+$/.test( i.str ) )
  const rows = []
  let totalUnits = null

  for( const [n, q] of quantities.entries() )
  {
    const price = table.find( i => column( i ) === 'wsp' && sameLine( i, q ) && /^\$/.test( i.str ) )

    if( !price )
    {
      totalUnits ??= Number( q.str )
      continue
    }

    const next = quantities[n + 1]?.page === q.page ? quantities[n + 1] : null
    const inRow = table.filter( i => i.page === q.page && i.y <= q.y + 2.5 && (!next || i.y > next.y + 2.5) )
    const text = name => inRow.filter( i => column( i ) === name ).sort( (a, b) => b.y - a.y ).map( i => inches( i.str ) )

    rows.push( {
      sku: text( 'sku' ).join( '' ) || null,
      description: text( 'item' ).join( ' ' ) || null,
      unitPrice: money( price.str ),
      quantity: Number( q.str ),
    } )
  }

  return {rows, totalUnits}
}
