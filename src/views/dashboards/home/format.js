// Whole dollars for dashboard figures: "$29,988"
export const dollars = n => Number( n ?? 0 ).toLocaleString( 'en-US', {style: 'currency', currency: 'USD', maximumFractionDigits: 0} )

// "$29.9k" for chart axes and tooltips with little room
export const shortDollars = n => n >= 1000 ? `$${(n / 1000).toFixed( n >= 10000 ? 0 : 1 )}k` : dollars( n )

// Change from `before` to `now` as a whole percentage, or null when
// there's nothing to compare with
export const percentChange = (now, before) => before > 0 ? Math.round( (now - before) / before * 100 ) : null
