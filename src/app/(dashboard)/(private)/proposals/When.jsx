'use client'

import { useEffect, useState } from 'react'

// A date and time in the viewer's own time zone, which only their browser
// knows
export default function When( {at} )
{
  const [text, setText] = useState( '' )

  useEffect( () => setText( at ? new Date( at ).toLocaleString( [], {dateStyle: 'medium', timeStyle: 'short'} ) : '—' ), [at] )

  return <span className='whitespace-nowrap'>{text}</span>
}
