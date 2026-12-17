// Faire's External API v2, for the parts of an order its email leaves
// out: the email lists at most four lines ("+N more items") and shows
// the payout before Faire's payout fee. GET /orders/{id} returns every
// line (SKU, quantity, wholesale price) and the actual payout costs.
//
// Authenticated with the brand's own API key (Brand Portal → Settings →
// Integrations), FAIRE_API_KEY. The API's order id is the email's order
// number lowercased, prefixed "bo_" ("AJBDYYWBBT" -> "bo_ajbdyywbbt").

import { phone } from './text.js'

const BASE_URL = 'https://www.faire.com/external-api/v2'

const cents = money => (money?.amount_minor ?? 0) / 100

// -> {lines, linesComplete, expectedLineCount, subtotal, discount,
// commission, commissionFee, commissionBps, total, state, retailer,
// buyerName, address}
// in the Channel Order shape
// (see parseIndieMeOrder()). Throws with a readable message on failure.
export async function fetchFaireOrder( externalOrderId )
{
  const key = process.env.FAIRE_API_KEY

  if( !key )
    throw new Error( 'FAIRE_API_KEY is not set' )

  const response = await fetch( `${BASE_URL}/orders/bo_${externalOrderId.toLowerCase()}`, {
    headers: {'X-FAIRE-ACCESS-TOKEN': key},
    cache: 'no-store',
  } )

  if( !response.ok )
    throw new Error( `GET order ${externalOrderId} returned ${response.status}${response.status === 404 ? ' (not found)' : ''}` )

  const order = await response.json()

  // Cancelled lines won't be made or shipped - unless the whole order
  // was cancelled, when they're kept so the order still shows what it was.
  const live = order.items.filter( i => i.state !== 'CANCELED' )
  const items = live.length ? live : order.items

  const lines = items.map( item => ({
    sku: item.sku || null,
    description: [item.product_name, item.variant_name && item.variant_name !== 'default' ? item.variant_name : null].filter( Boolean ).join( ', ' ) || null,
    unitPrice: cents( item.price ?? {amount_minor: item.price_cents} ),
    quantity: item.quantity,
  }) )

  const costs = order.payout_costs ?? {}
  const discount = cents( costs.total_brand_discounts )

  return {
    lines,
    linesComplete: true,
    expectedLineCount: lines.length,
    subtotal: Math.round( lines.reduce( (sum, l) => sum + l.unitPrice * l.quantity, 0 ) * 100 ) / 100,
    discount: discount || null,
    commission: cents( costs.commission ),
    commissionFee: cents( costs.payout_fee ),
    commissionBps: costs.commission_bps ?? null,
    total: costs.total_payout ? cents( costs.total_payout ) : null,
    state: order.state,
    retailer: order.address?.company_name || order.address?.name || null,
    buyerName: [order.customer?.first_name, order.customer?.last_name].filter( Boolean ).join( ' ' ) || null,
    address: order.address ? {
      name: order.address.name || null,
      company: order.address.company_name || null,
      street1: order.address.address1 || null,
      street2: order.address.address2 || null,
      city: order.address.city || null,
      state: order.address.state_code || order.address.state || null,
      postalCode: order.address.postal_code || null,
      country: order.address.country_code || order.address.country || null,
      phone: phone( order.address.phone_number ),
      email: null,
    } : null,
  }
}

// Folds the API's order into a parsed Faire order (or a stored Channel
// Order's fields). Faire's payout fee is added to the commission, so
// subtotal - discount - commission still equals the payout (total). For
// a parsed order (with `buyer`), the API's retailer, buyer and address
// fill in whatever the source left blank - a packing slip whose names
// couldn't be read (see fairePdf.js), the email's missing phone.
export function withFaireApiOrder( order, api )
{
  const fee = api.commissionFee
  const percent = api.commissionBps != null ? `${api.commissionBps / 100}% Commission` : 'Commission'
  const label = (order.commissionLabel ?? percent).replace( / \+ payout fee$/, '' )

  const filled = (source, from) => Object.fromEntries( Object.entries( source ).map( ([k, v]) => [k, v ?? from?.[k] ?? null] ) )

  const people = order.buyer && {
    buyer: filled( order.buyer, {company: api.retailer, name: api.buyerName, phone: api.address?.phone} ),
    shipTo: order.shipTo ? filled( order.shipTo, api.address ) : api.address,
  }

  return {
    ...order,
    ...people,
    lines: api.lines,
    linesComplete: api.linesComplete,
    expectedLineCount: api.expectedLineCount,
    subtotal: api.subtotal,
    discount: api.discount,
    commission: Math.round( (api.commission + fee) * 100 ) / 100,
    commissionLabel: fee ? `${label} + payout fee` : label,
    total: api.total ?? order.total,
  }
}
