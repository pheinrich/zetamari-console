// What can be attached to a contact, shared by server and browser: the image
// types every browser shows, with their files' extensions, up to a size.
export const PERSON_IMAGE_TYPES = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif'}
export const MAX_IMAGE_BYTES = 25 * 1024 * 1024

// The square dragged out from `start` to `point` over an image `width` x
// `height`, all in the same units -> {left, top, size}. It's as big as the
// longer side of the drag, but stays on the image.
export function squareFrom( start, point, {width, height} )
{
  const right = point.x >= start.x
  const down = point.y >= start.y
  const room = Math.min( right ? width - start.x : start.x, down ? height - start.y : start.y )
  const size = Math.max( 0, Math.min( room, Math.max( Math.abs( point.x - start.x ), Math.abs( point.y - start.y ) ) ) )

  return {left: right ? start.x : start.x - size, top: down ? start.y : start.y - size, size}
}

// `square` moved by dx, dy, staying on the image.
export function moveSquare( {left, top, size}, dx, dy, {width, height} )
{
  const within = (n, max) => Math.max( 0, Math.min( max, n ) )

  return {left: within( left + dx, width - size ), top: within( top + dy, height - size ), size}
}
