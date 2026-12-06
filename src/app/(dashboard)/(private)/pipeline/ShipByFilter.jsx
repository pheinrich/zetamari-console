'use client'

import { useState } from 'react'

import Button from '@mui/material/Button'
import FormControlLabel from '@mui/material/FormControlLabel'
import Popover from '@mui/material/Popover'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'

import { format, parseISO } from 'date-fns'

import DateField from '@/components/DateField'

export const ANY_SHIP_BY = {mode: 'any', from: '', to: ''}

const MODES = [
  {value: 'any', label: 'Any date'},
  {value: 'before', label: 'On or before'},
  {value: 'after', label: 'On or after'},
  {value: 'between', label: 'Between'},
]

const short = date => format( parseISO( date ), 'MMM d' )

// Whether a ship-by date ('YYYY-MM-DD') passes the filter - every bound
// inclusive, a missing bound no limit. With any bound set, an Order with
// no ship-by date doesn't pass.
export function matchesShipBy( date, {mode, from, to} = ANY_SHIP_BY )
{
  const after = (mode === 'after' || mode === 'between') && from
  const before = (mode === 'before' || mode === 'between') && to

  if( !after && !before )
    return true

  return !!date && (!after || date >= from) && (!before || date <= to)
}

export function shipByLabel( {mode, from, to} )
{
  if( mode === 'before' && to )
    return `Ship by: on or before ${short( to )}`

  if( mode === 'after' && from )
    return `Ship by: on or after ${short( from )}`

  if( mode === 'between' && from && to )
    return `Ship by: ${short( from )} - ${short( to )}`

  if( mode === 'between' && (from || to) )
    return from ? `Ship by: on or after ${short( from )}` : `Ship by: on or before ${short( to )}`

  return 'Ship by: any'
}

// A button naming the Ship By filter, opening a menu to choose: any date,
// on or before one, on or after one, or between two (inclusive). Each
// change applies at once - onChange( {mode, from, to} ).
export default function ShipByFilter( {value = ANY_SHIP_BY, onChange} )
{
  const [anchor, setAnchor] = useState( null )
  const active = !matchesShipBy( null, value )

  const set = partial => onChange( {...value, ...partial} )

  return (
    <>
      <Button
        variant={active ? 'tonal' : 'outlined'}
        color={active ? 'primary' : 'secondary'}
        onClick={e => setAnchor( e.currentTarget )}
        startIcon={<i className='ri-calendar-schedule-line' />}
        endIcon={<i className='ri-arrow-down-s-line' />}
      >
        {shipByLabel( value )}
      </Button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor( null )}
        anchorOrigin={{vertical: 'bottom', horizontal: 'right'}}
        transformOrigin={{vertical: 'top', horizontal: 'right'}}
      >
        <div className='flex flex-col gap-3 p-4 is-[300px]'>
          <RadioGroup value={value.mode} onChange={e => set( {mode: e.target.value} )}>
            {MODES.map( m => <FormControlLabel key={m.value} value={m.value} control={<Radio size='small' />} label={m.label} /> )}
          </RadioGroup>
          {(value.mode === 'after' || value.mode === 'between') && (
            <DateField size='small' label={value.mode === 'between' ? 'From' : 'Date'} clearable value={value.from} onChange={from => set( {from} )} maxDate={value.mode === 'between' ? value.to || undefined : undefined} />
          )}
          {(value.mode === 'before' || value.mode === 'between') && (
            <DateField size='small' label={value.mode === 'between' ? 'To' : 'Date'} clearable value={value.to} onChange={to => set( {to} )} minDate={value.mode === 'between' ? value.from || undefined : undefined} />
          )}
        </div>
      </Popover>
    </>
  )
}
