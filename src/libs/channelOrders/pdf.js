import { getDocumentProxy } from 'unpdf'

import { parseFaireSlip, isFaireSlip } from './fairePdf.js'
import { parseIndieMeInvoice, isIndieMeInvoice } from './indiemePdf.js'
import { clean } from './text.js'

// Order PDFs: the documents a channel offers in place of its email - an
// IndieMe invoice, a Faire packing slip - forwarded to the intake address
// as attachments (see forwarded.js). Each is read as positioned text and
// parsed by layout: unlike the HTML emails, a PDF has no markup, only
// text runs placed on the page, so its fields are found by where they
// sit (beside a label, under a column heading).
//
// Kept free of '@/' imports, like the email parsers, so it can be run
// with plain `node` against saved PDFs.

const PDF_PARSERS = [
  {channel: 'indieme', recognize: isIndieMeInvoice, parse: parseIndieMeInvoice},
  {channel: 'faire', recognize: isFaireSlip, parse: parseFaireSlip},
]

// Whether the bytes are a PDF (vs. an RFC 5322 email - see ingest.js,
// which stores both).
export function isPdf( bytes )
{
  return Buffer.from( bytes.subarray( 0, 5 ) ).toString( 'latin1' ) === '%PDF-'
}

// -> {pages: [{number, width, height}], items: [{page, x, y, str, font}]}:
// every non-blank text run, in reading order (page by page, top to
// bottom, left to right). x/y are PDF points from the page's bottom-left,
// so a larger y is higher up the page.
export async function readPdf( bytes )
{
  const pdf = await getDocumentProxy( new Uint8Array( bytes ) )
  const pages = []
  const items = []

  try
  {
    for( let number = 1; number <= pdf.numPages; number++ )
    {
      const page = await pdf.getPage( number )
      const [, , width, height] = page.view
      const content = await page.getTextContent()

      pages.push( {number, width, height} )

      for( const item of content.items )
      {
        const str = clean( item.str )

        if( str )
          items.push( {page: number, x: item.transform[4], y: item.transform[5], str, font: item.fontName} )
      }
    }
  }
  finally
  {
    await pdf.loadingTask.destroy()
  }

  items.sort( (a, b) => a.page - b.page || b.y - a.y || a.x - b.x )

  return {pages, items}
}

// Which channel's order PDF this is, or null if it's none of them (a
// shipping label, say). `filename` is the attachment's name, which
// channels set to something recognizable ("Faire_Packing_Slip_….pdf").
export function orderPdfChannel( doc, filename )
{
  return PDF_PARSERS.find( p => p.recognize( doc, clean( filename ) ) )?.channel ?? null
}

// -> {channel, order} (the shape the email parsers return - see
// parseIndieMeOrder()), or null when it isn't an order PDF. Throws when
// it is one but can't be read, so it's kept as failed for replay - the
// error carrying the `channel` it's from.
export async function parseOrderPdf( bytes, filename )
{
  const doc = await readPdf( bytes )
  const channel = orderPdfChannel( doc, filename )

  if( !channel )
    return null

  try
  {
    return {channel, order: PDF_PARSERS.find( p => p.channel === channel ).parse( doc, clean( filename ) )}
  }
  catch( error )
  {
    error.channel = channel
    throw error
  }
}
