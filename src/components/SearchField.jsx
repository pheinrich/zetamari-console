'use client'

import { useEffect, useRef, useState } from 'react'

import IconButton from '@mui/material/IconButton'
import InputAdornment from '@mui/material/InputAdornment'
import TextField from '@mui/material/TextField'

// A search box: a small TextField with an X that empties it once there's
// text. onChange( text ) gets the string itself, not an event. `debounce`
// (ms) holds it back until typing pauses; clearing always applies at once.
// `icon` shows a magnifier in front.
export default function SearchField( {value, onChange, debounce = 0, icon = false, ...props} )
{
  const [text, setText] = useState( value )
  const inputRef = useRef( null )
  const timer = useRef( null )

  useEffect( () => { setText( value ) }, [value] )
  useEffect( () => () => clearTimeout( timer.current ), [] )

  function change( next, delay )
  {
    clearTimeout( timer.current )
    setText( next )

    if( delay )
      timer.current = setTimeout( () => onChange( next ), delay )
    else
      onChange( next )
  }

  function clear()
  {
    change( '', 0 )
    inputRef.current?.focus()
  }

  return (
    <TextField
      size='small'
      {...props}
      inputRef={inputRef}
      value={text}
      onChange={e => change( e.target.value, debounce )}
      slotProps={{
        input: {
          startAdornment: icon && <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment>,

          // Hidden rather than absent when empty, so the box keeps its width
          endAdornment: (
            <InputAdornment position='end' style={{visibility: text ? 'visible' : 'hidden'}}>
              <IconButton size='small' edge='end' aria-label='Clear search' title='Clear' onMouseDown={e => e.preventDefault()} onClick={clear}>
                <i className='ri-close-line' />
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  )
}
