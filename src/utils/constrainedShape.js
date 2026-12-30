const ROOT3 = Math.sqrt( 3 )

// Shape keys (ShapeType.key - see @/db/models/ShapeType) whose outside
// contour constrains height/width to a fixed aspect ratio (matches
// buildFromType()'s geometry in @/libs/mirror - circles/squares are 1:1,
// vesica piscis is 1:root(3)). Every other basic shape (chapel arch,
// gothic arch, oval, rectangle) - and any custom svgData shape - has
// independently adjustable width/height.
export const CONSTRAINED_SHAPE_KEYS = new Set( ['circle', 'square', 'vesica piscis'] )

// The height a width gives such a shape, or undefined for any other
export function constrainedHeight( width, shapeKey )
{
  if( 'circle' === shapeKey || 'square' === shapeKey )
    return width
  if( 'vesica piscis' === shapeKey )
    return ROOT3 * width

  return undefined
}

export function constrainedWidth( height, shapeKey )
{
  if( 'circle' === shapeKey || 'square' === shapeKey )
    return height
  if( 'vesica piscis' === shapeKey )
    return height / ROOT3

  return undefined
}
