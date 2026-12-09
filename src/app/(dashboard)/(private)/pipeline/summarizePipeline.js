// What's still to ship, summed for PipelineStats: `orders` as
// readPipelineOrders() gives them (each with its remaining `lines`),
// `pieces` as readPiecesForProduction() does - both already narrowed by
// whatever filter applies - and `allOrderCount`, the unfiltered order
// count. Dates are compared in the browser's local time, so call it
// client-side: "overdue" means past the ship-by date where the person is.
const iso = date => `${date.getFullYear()}-${String( date.getMonth() + 1 ).padStart( 2, '0' )}-${String( date.getDate() ).padStart( 2, '0' )}`

export function summarizePipeline( {orders, pieces, allOrderCount = orders.length} )
{
  const today = new Date()
  const todayIso = iso( today )
  const weekIso = iso( new Date( today.getFullYear(), today.getMonth(), today.getDate() + 7 ) )
  const dates = orders.map( o => o.shipDate ).filter( Boolean )
  const lines = orders.flatMap( o => o.lines )

  return {
    allOrderCount,
    orderCount: orders.length,
    partlyShipped: orders.filter( o => o.fulfillmentStatus === 'partly shipped' ).length,
    itemCount: lines.reduce( (n, l) => n + l.quantity, 0 ),
    productCount: new Set( lines.map( l => l.productId ) ).size,
    inProduction: pieces.filter( p => p.phase !== 'Ready' ).length,
    ready: pieces.filter( p => p.phase === 'Ready' ).length,
    overdue: dates.filter( d => d < todayIso ).length,
    dueThisWeek: dates.filter( d => d >= todayIso && d <= weekIso ).length,
    nextShipBy: dates.filter( d => d >= todayIso ).sort()[0] ?? null,
  }
}
