// Reads our own orders from Artful Home's Artist Center, for what its order
// emails leave out: ship dates, shipping method, wholesale price, status, and
// where each is going. It has no published API; these are the requests its own
// Manage Orders page makes, and could change without notice.
//
// Only the two paths in PATHS are ever requested, and neither changes anything
// there. Artist Center can also commit and ship orders: keep those out of here.
//
// Its replies carry more about customers than its pages show us (street,
// phone, billing address). readOrders() picks out only what the pages show;
// nothing else may be kept or logged.

const PATHS = {
  signIn: '/rest/phoenixLogin/authenticatePhoenixUser',
  search: '/rest/artistCenter/orders/searchPurchaseOrders',
}

const STATUSES = {1: 'new', 2: 'committed', 3: 'canceled', 4: 'shipped', 5: 'partially shipped'}
const TIMEOUT_MS = 15_000
const NEWEST = 100   // about five months of orders

// Artful Home turned us away (a wrong password, a block, "too many
// requests"): stop asking until a person has looked into it.
export class ArtfulHomeRefusal extends Error {}

export function artfulHomeConfigured()
{
  const {ARTFULHOME_EXTRANET, ARTFULHOME_USERNAME, ARTFULHOME_PASSWORD} = process.env

  return Boolean( ARTFULHOME_EXTRANET && ARTFULHOME_USERNAME && ARTFULHOME_PASSWORD )
}

// Signs in and reads one order by its PO number ("2103635-AT7859"), or
// without one the newest NEWEST -> orders as readOrders() gives them.
// `takeTurn` is awaited before each request, to pace them.
export async function fetchArtfulHomeOrders( {ref = null, takeTurn} )
{
  if( !artfulHomeConfigured() )
    throw new Error( 'ARTFULHOME_EXTRANET, ARTFULHOME_USERNAME and ARTFULHOME_PASSWORD must all be set' )

  const origin = new URL( process.env.ARTFULHOME_EXTRANET ).origin
  const cookies = new Map()

  await takeTurn()
  await post( origin, 'signIn', {
    username: process.env.ARTFULHOME_USERNAME,
    password: process.env.ARTFULHOME_PASSWORD,
    keepMeSignedIn: false,
    emailConfirmUUID: null,
  }, cookies )

  await takeTurn()

  const found = await post( origin, 'search', ref ? {orderId: ref.split( '-' )[0], start: 0, limit: 5} : {
    purchaseOrderStatuses: Object.keys( STATUSES ).map( Number ),
    start: 0,
    limit: NEWEST,
    sorts: [{field: 'orderDetails.order.dateCreated', aggregation: 'MIN', direction: 'DESC'}],
  }, cookies )

  const orders = readOrders( found )

  return ref ? orders.filter( o => o.ref === ref ) : orders
}

async function post( origin, name, body, cookies )
{
  const what = name === 'signIn' ? 'signing in' : 'reading orders'

  const response = await fetch( origin + PATHS[name], {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'order-sync/1.0',
      ...(cookies.size && {Cookie: [...cookies].map( ([k, v]) => `${k}=${v}` ).join( '; ' )}),
    },
    body: JSON.stringify( body ),
    redirect: 'manual',
    cache: 'no-store',
    signal: AbortSignal.timeout( TIMEOUT_MS ),
  } ).catch( error => {
    throw new Error( `Artful Home didn't answer when ${what} (${error.name === 'TimeoutError' ? 'timed out' : error.message})` )
  } )

  for( const cookie of response.headers.getSetCookie() )
  {
    const [, key, value] = cookie.match( /^([^=;]+)=([^;]*)/ ) ?? []

    if( key )
      cookies.set( key.trim(), value )
  }

  const reply = await response.json().catch( () => null )
  const complaint = Object.keys( reply?.errorMessages ?? {} ).length > 0

  // Its sign-in page is where an expired or refused session is sent
  const refused = [401, 403, 429].includes( response.status ) || (response.status >= 300 && response.status < 400)
    || (name === 'signIn' && ((response.status >= 400 && response.status < 500) || complaint))

  if( refused )
    throw new ArtfulHomeRefusal( `Artful Home refused us when ${what} (${response.status})` )

  if( !response.ok || complaint )
    throw new Error( `Artful Home had a problem when ${what} (${response.status})` )

  return reply
}

// A search's reply -> [{ref, status, orderedOn, shipDate, shippedOn,
// shippingMethod, shipTo: {name, city, state}, lines: [{sku, unitPrice}]}].
// `shipDate` is the date we committed to, or before that the one expected.
export function readOrders( reply )
{
  if( !Array.isArray( reply?.results ) )
    throw new Error( 'Artful Home\'s order list isn\'t in the form we know - it may have changed' )

  // A record is sent whole once, with an `idTag`; elsewhere its tag stands in
  const byTag = new Map()

  const index = value => {
    if( !value || typeof value !== 'object' )
      return

    if( value.idTag )
      byTag.set( value.idTag, value )

    Object.values( value ).forEach( index )
  }

  index( reply.results )

  const get = value => (typeof value === 'string' && value.startsWith( '__idTag_' ) ? byTag.get( value ) : value) ?? null

  return reply.results.map( get ).map( po => {
    const status = get( po?.status )
    const details = (get( po?.orderDetails ) ?? []).map( get ).filter( Boolean )

    if( !po?.purchaseOrderRef || !status || !details.length )
      throw new Error( 'An Artful Home order isn\'t in the form we know - it may have changed' )

    // As its own list does: the earliest to ship, the latest shipped
    const days = key => details.map( d => d[key] ).filter( Boolean ).map( centralDay ).sort()
    const order = get( details[0].order )
    const address = get( order?.shippingAddress )
    const method = get( get( details[0].purchase )?.shippingMethod )

    return {
      ref: po.purchaseOrderRef,
      status: STATUSES[status.id] ?? String( status.briefDescription ).toLowerCase().slice( 0, 32 ),
      orderedOn: order?.dateCreated ? centralDay( order.dateCreated ) : null,
      shipDate: days( 'estimatedShipDate' )[0] ?? days( 'targetShipDate' )[0] ?? null,
      shippedOn: days( 'actualShipDate' ).at( -1 ) ?? null,
      shippingMethod: method?.briefDescription ?? null,
      shipTo: address && {
        name: [address.firstName, address.lastName].filter( Boolean ).join( ' ' ) || null,
        city: address.city ?? null,
        state: address.state ?? null,
      },
      lines: details.map( d => ({sku: get( d.product )?.sku ?? null, unitPrice: d.itemCost ?? null}) ),
    }
  } )
}

// Its dates are midnights in Wisconsin, as milliseconds -> 'YYYY-MM-DD'
const centralDay = ms => new Intl.DateTimeFormat( 'en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'} ).format( new Date( ms ) )
