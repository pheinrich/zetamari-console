'use client'

import { useState } from 'react'

import Button from '@mui/material/Button'
import Popover from '@mui/material/Popover'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

const YES_NO = [['', 'All'], ['yes', 'Yes'], ['no', 'No']]
const TYPE_ROLES = {wholesale: 'Wholesale Customer', retail: 'Retail Customer'}

// '' is each filter's "no filter". `test` says whether a customer passes
// any other value.
const FILTERS = [
  {
    id: 'type',
    label: 'Type',
    options: [['', 'All'], ['wholesale', 'Wholesale'], ['retail', 'Retail']],
    test: (c, value) => Boolean( c.Roles?.some( r => r.name === TYPE_ROLES[value] ) ),
  },
  {
    // Tri-state - see the acceptsEmailMarketing model doc comment. 'no' is
    // an explicit opt-out (false), not merely unknown (null).
    id: 'marketing',
    label: 'Accepts Email Marketing',
    options: [...YES_NO, ['unknown', 'Unknown']],
    test: (c, value) => (c.acceptsEmailMarketing ?? null) === {yes: true, no: false, unknown: null}[value],
  },
  {id: 'hasOrdered', label: 'Has Ordered', options: YES_NO, test: (c, value) => Boolean( c.orderCount ) === ('yes' === value)},
  {id: 'hasAttended', label: 'Has Attended Class', options: YES_NO, test: (c, value) => Boolean( c.classCount ) === ('yes' === value)},
  {id: 'hasThumbnail', label: 'Has Thumbnail', options: YES_NO, test: (c, value) => c.hasThumbnail === ('yes' === value)},
  {id: 'hasImages', label: 'Has Images', options: YES_NO, test: (c, value) => c.hasImages === ('yes' === value)},
  {id: 'hasTestimonial', label: 'Has Testimonial', options: YES_NO, test: (c, value) => c.hasTestimonial === ('yes' === value)},
]

// The customers that pass `filters`. A view kept from before the filters
// changed (see useTableViewState.js) may lack some, or have others.
export function filterCustomers( customers, filters )
{
  const active = FILTERS.filter( f => filters?.[f.id] )

  return (customers ?? []).filter( c => active.every( f => f.test( c, filters[f.id] ) ) )
}

// A Filter button, saying how many are on, that opens a popup to choose them.
// Each choice applies at once. Controlled by the caller (filters +
// onFiltersChange), which lets the selected values persist via
// CustomersListTable's useTableViewState instead of resetting on remount.
export default function CustomerTableFilters( {filters, onFiltersChange} )
{
  const [anchor, setAnchor] = useState( null )
  const count = FILTERS.filter( f => filters?.[f.id] ).length

  return (
    <>
      <Button
        variant='outlined'
        color={count ? 'primary' : 'secondary'}
        aria-haspopup='dialog'
        aria-expanded={Boolean( anchor )}
        onClick={e => setAnchor( e.currentTarget )}
        startIcon={<i className='ri-filter-3-line' />}
      >
        {count ? `Filter (${count})` : 'Filter'}
      </Button>
      <Popover
        open={Boolean( anchor )}
        anchorEl={anchor}
        onClose={() => setAnchor( null )}
        anchorOrigin={{vertical: 'bottom', horizontal: 'left'}}
        transformOrigin={{vertical: 'top', horizontal: 'left'}}
        slotProps={{paper: {role: 'dialog', 'aria-label': 'Filters', className: 'mbs-1'}}}
      >
        <div className='grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 p-5'>
          {FILTERS.map( ({id, label, options}) => (
            <div key={id} className='flex flex-col gap-1'>
              <Typography id={`customer-${id}-filter`} variant='body2' className='font-medium' color='text.primary'>{label}</Typography>
              <ToggleButtonGroup
                exclusive
                size='small'
                color='primary'
                className='flex-wrap'
                aria-labelledby={`customer-${id}-filter`}
                value={filters?.[id] ?? ''}
                onChange={(e, value) => null !== value && onFiltersChange( {...filters, [id]: value} )}
              >
                {options.map( ([value, text]) => <ToggleButton key={value} value={value}>{text}</ToggleButton> )}
              </ToggleButtonGroup>
            </div>
          ) )}
          <Button className='self-end justify-self-end' size='small' color='secondary' variant='outlined' disabled={!count} onClick={() => onFiltersChange( {} )}>Reset</Button>
        </div>
      </Popover>
    </>
  )
}
