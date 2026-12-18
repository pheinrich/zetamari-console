// The shapes the tracking sheets stand for customers with: an empty outline
// per piece, to be crossed off by hand, so each has to be told from the
// others at a glance on paper.

// On a 32 x 32 grid, each wide enough across `y` (the middle, if not
// given) for a date to sit there
const SHAPES = [
  {d: 'M4 4H28V28H4Z'},                                                                       // square
  {d: 'M16 3A13 13 0 1 1 16 29A13 13 0 1 1 16 3Z'},                                           // circle
  {d: 'M16 3L30 28H2Z', y: 21},                                                               // triangle
  {d: 'M2 4H30L16 29Z', y: 12},                                                               // inverted triangle
  {d: 'M16 1L31 16L16 31L1 16Z'},                                                             // diamond
  {d: 'M9 4H23L30 16L23 28H9L2 16Z'},                                                         // hexagon
  {d: 'M16 2L20 12L31 12.5L22.5 19.5L25.5 30L16 24L6.5 30L9.5 19.5L1 12.5L12 12Z', y: 17},    // star
  {d: 'M16 29C4 20 2 15 2 11C2 3 13 2 16 9C19 2 30 3 30 11C30 15 28 20 16 29Z', y: 14},       // heart
  {d: 'M11 3H21V11H29V21H21V29H11V21H3V11H11Z'},                                              // plus
  {d: 'M16 2L29 13V29H3V13Z', y: 20},                                                         // house
  {d: 'M16 1C19 9 26 13 26 20A10 10 0 0 1 6 20C6 13 13 9 16 1Z', y: 20},                      // drop
  {d: 'M10 7H31L22 25H1Z'},                                                                   // parallelogram
  {d: 'M2 10H16V3L30 16L16 29V22H2Z', y: 16},                                                 // right arrow
  {d: 'M30 10H16V3L2 16L16 29V22H30Z', y: 16},                                                // left arrow
  {d: 'M2 5H31L25 16L31 27H2Z'},                                                              // pennant
  {d: 'M2 25A14 18 0 0 1 30 25Z', y: 18},                                                     // dome
  {d: 'M4 2H28L24 16L28 30H4L8 16Z'},                                                         // hourglass
  {d: 'M1 4L16 9L31 4V28L16 23L1 28Z'},                                                       // bow tie
  {d: 'M16 0L21 11L32 16L21 21L16 32L11 21L0 16L11 11Z'},                                     // four-pointed star
  {d: 'M9 1L16 7L23 1L31 9L25 16L31 23L23 31L16 25L9 31L1 23L7 16L1 9Z'},                     // X
]

// Then all of them again, drawn differently
const STROKES = [
  {strokeWidth: 1.5},
  {strokeWidth: 3.5},
  {strokeWidth: 1.75, strokeDasharray: '3 2.5'},
]

const SHAPE_COUNT = SHAPES.length * STROKES.length

// Gives each customer a shape of their own: {customerId: shape}. Where a
// customer starts looking comes from their id, and lower ids choose first,
// so most keep theirs from one printout to the next as Orders come and go.
// Plain outlines run out before any heavy or dashed one is used. (Past
// SHAPE_COUNT customers, shapes repeat.)
export function assignShapes( customerIds )
{
  const taken = new Set()
  const shapes = {}

  for( const id of [...new Set( customerIds )].sort( (a, b) => a - b ) )
  {
    if( taken.size === SHAPE_COUNT )
      taken.clear()

    for( let i = 0; i < SHAPE_COUNT; i++ )
    {
      const shape = Math.floor( i / SHAPES.length ) * SHAPES.length + (id + i) % SHAPES.length

      if( !taken.has( shape ) )
      {
        taken.add( shape )
        shapes[id] = shape
        break
      }
    }
  }

  return shapes
}

// One shape, with `text` (a short date) over it if given
export default function CustomerShape( {shape, text, title, size = 40} )
{
  const {d, y = 16} = SHAPES[shape % SHAPES.length]

  return (
    <svg
      width={size}
      height={size}
      viewBox='-1 -1 34 34'
      role='img'
      aria-label={title}
      className='inline-block align-middle shrink-0 text-textPrimary'
    >
      {title && <title>{title}</title>}
      <path d={d} fill='none' stroke='currentColor' strokeLinejoin='round' {...STROKES[Math.floor( shape / SHAPES.length )]} />
      {text && (
        <text
          x={16}
          y={y}
          dominantBaseline='central'
          textAnchor='middle'
          fontSize={9.5}
          fontWeight={600}
          fill='currentColor'

          // A halo, so the date reads where it crosses the outline
          stroke='var(--mui-palette-background-paper)'
          strokeWidth={1.5}
          paintOrder='stroke'
        >
          {text}
        </text>
      )}
    </svg>
  )
}
