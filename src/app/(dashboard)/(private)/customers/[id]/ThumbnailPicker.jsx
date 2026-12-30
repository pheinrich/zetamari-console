'use client'

import { useRef, useState } from 'react'

import Typography from '@mui/material/Typography'

import { moveSquare, squareFrom } from '@/utils/personImages'

const PREVIEW = 72
const SMALLEST = 12   // px on screen; less is a slip of the mouse, not a choice

// An image to drag a square out on, for a contact's thumbnail. Dragging
// inside the square moves it; anywhere else starts a new one. onChange()
// gets the square as fractions of the image, {left, top, size} (left and
// size of its width, top of its height), or null while there isn't one.
export default function ThumbnailPicker( {src, alt, onChange} )
{
  const area = useRef( null )
  const drag = useRef( null )   // {start, moving: the square being moved, bounds}
  const [square, setSquare] = useState( null )   // in fractions, as onChange() gives it

  function pointIn( e, {left, top, width, height} )
  {
    return {x: Math.max( 0, Math.min( width, e.clientX - left ) ), y: Math.max( 0, Math.min( height, e.clientY - top ) )}
  }

  function down( e )
  {
    if( e.button !== 0 )
      return

    e.preventDefault()
    e.currentTarget.setPointerCapture( e.pointerId )

    const bounds = area.current.getBoundingClientRect()
    const start = pointIn( e, bounds )
    const now = square && {left: square.left * bounds.width, top: square.top * bounds.height, size: square.size * bounds.width}
    const inside = now && start.x >= now.left && start.x <= now.left + now.size && start.y >= now.top && start.y <= now.top + now.size

    drag.current = {start, bounds, moving: inside ? now : null}
  }

  function move( e )
  {
    if( !drag.current )
      return

    const {start, bounds, moving} = drag.current
    const point = pointIn( e, bounds )
    const next = moving ? moveSquare( moving, point.x - start.x, point.y - start.y, bounds ) : squareFrom( start, point, bounds )

    if( next.size < SMALLEST )
      return

    const fractions = {left: next.left / bounds.width, top: next.top / bounds.height, size: next.size / bounds.width}

    setSquare( fractions )
    onChange( fractions )
  }

  const percent = n => `${n * 100}%`

  return (
    <div className='flex flex-col items-center gap-4'>
      <div
        ref={area}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        className='relative overflow-hidden cursor-crosshair select-none'
        style={{touchAction: 'none', lineHeight: 0}}
      >
        <img src={src} alt={alt} draggable={false} style={{display: 'block', maxInlineSize: '100%', maxBlockSize: '55vh'}} />
        {square && (
          <div
            className='absolute cursor-move'
            style={{
              left: percent( square.left ),
              top: percent( square.top ),
              width: percent( square.size ),
              aspectRatio: '1',
              outline: '2px solid white',
              boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.5)',
            }}
          />
        )}
      </div>
      <div className='flex items-center gap-4'>
        {square && (
          <div className='overflow-hidden rounded-full shrink-0 relative' style={{inlineSize: PREVIEW, blockSize: PREVIEW}}>
            <img
              src={src}
              alt='Thumbnail preview'
              className='absolute'
              style={{
                width: PREVIEW / square.size,
                maxWidth: 'none',
                left: -square.left * PREVIEW / square.size,
                top: 0,
                transform: `translateY(${-square.top * 100}%)`,
              }}
            />
          </div>
        )}
        <Typography color='text.secondary'>{square ? 'Drag the square to move it, or drag elsewhere to start again.' : 'Drag out a square on the image.'}</Typography>
      </div>
    </div>
  )
}
