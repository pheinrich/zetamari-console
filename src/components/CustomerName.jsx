'use client'

import Link from 'next/link'

import Typography from '@mui/material/Typography'

import { customerContactName, customerDisplayName } from '@/utils/customerName'

// How every list and header names a customer: their company, if they
// have one, with the person's name beneath; else just their name. `href`
// links the top line; `dense` is for tightly packed tables.
export default function CustomerName( {customer, ...props} )
{
  return <NameLines name={customerDisplayName( customer )} contact={customerContactName( customer )} {...props} />
}

// The same two lines, from names already worked out (a Channel Order's buyer)
export function NameLines( {name, contact, href, dense = false} )
{
  const link = href ? {component: Link, href} : {}

  return (
    <div className='flex flex-col'>
      <Typography variant={dense ? 'body2' : 'body1'} className='font-medium' color='text.primary' {...link}>{name}</Typography>
      {contact && <Typography variant={dense ? 'caption' : 'body2'}>{contact}</Typography>}
    </div>
  )
}
