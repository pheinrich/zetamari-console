// Layout helpers for reading order PDFs (see pdf.js's readPdf() for the
// items they take): finding a label, the value beside it, the lines
// under a heading. Free of '@/' imports, like the parsers using them.

// The first item whose text is exactly `str` (or matches it, a RegExp).
export function find( items, str )
{
  return items.find( i => typeof str === 'string' ? i.str === str : str.test( i.str ) ) ?? null
}

// Whether two items sit on one line (their baselines within a point or two).
export function sameLine( a, b, tolerance = 2.5 )
{
  return a.page === b.page && Math.abs( a.y - b.y ) <= tolerance
}

// The value printed to the right of a label on its line - the nearest
// such item - or null.
export function rightOf( items, label )
{
  if( !label )
    return null

  return items
    .filter( i => i !== label && sameLine( i, label ) && i.x > label.x )
    .sort( (a, b) => a.x - b.x )[0] ?? null
}

// The column of lines under a heading: items left-aligned with it
// (within `tolerance` points), going down the page from just below it
// until a gap of more than `gap` points, or `stop` (a predicate) is met.
export function linesBelow( items, heading, {tolerance = 4, gap = 24, stop = null} = {} )
{
  const below = items
    .filter( i => i.page === heading.page && i.y < heading.y - 1 && Math.abs( i.x - heading.x ) <= tolerance )
    .sort( (a, b) => b.y - a.y )

  const lines = []
  let lastY = heading.y

  for( const item of below )
  {
    if( lastY - item.y > gap || stop?.( item ) )
      break

    lines.push( item )
    lastY = item.y
  }

  return lines
}
