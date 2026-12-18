'use client'

import CardContent from '@mui/material/CardContent'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'

// `width` is just enough for the label and the longest option, so that
// all the filters fit on one line (they wrap only on phones).
const FILTERS = [
  {id: 'type', label: 'Type', width: 130, options: [['', 'All Types'], ['wholesale', 'Wholesale'], ['retail', 'Retail']]},
  {id: 'marketing', label: 'Email Marketing', width: 170, options: [['', 'All'], ['yes', 'Opted In'], ['no', 'Opted Out'], ['unknown', 'Unknown']]},
  {id: 'orders', label: 'Orders', width: 155, options: [['', 'All'], ['some', 'Has ordered'], ['none', 'Never ordered']]},
  {id: 'classes', label: 'Classes', width: 160, options: [['', 'All'], ['some', 'Has attended'], ['none', 'Never attended']]},
]

// The customers that pass `filters`. Defensive defaults - a view persisted
// from before this filter set changed (see useTableViewState.js) may be
// missing newer keys entirely.
export function filterCustomers( customers, filters )
{
  const { type = '', marketing = '', orders = '', classes = '' } = filters || {}
  const roleName = 'wholesale' === type ? 'Wholesale Customer' : 'retail' === type ? 'Retail Customer' : null

  return (customers ?? []).filter( customer => {
    if( roleName && !customer.Roles?.some( r => r.name === roleName ) ) return false

    // Tri-state - see the acceptsEmailMarketing model doc comment.
    // 'no' here means an explicit opt-out (false), not merely "unknown"
    // (null), which has its own option below.
    if( marketing === 'yes' && true !== customer.acceptsEmailMarketing ) return false
    if( marketing === 'no' && false !== customer.acceptsEmailMarketing ) return false
    if( marketing === 'unknown' && null != customer.acceptsEmailMarketing ) return false

    if( orders === 'none' && customer.orderCount ) return false
    if( orders === 'some' && !customer.orderCount ) return false

    if( classes === 'none' && customer.classCount ) return false
    if( classes === 'some' && !customer.classCount ) return false

    return true
  } )
}

// Controlled by the caller (filters + onFiltersChange), which lets the
// selected values persist via CustomersListTable's useTableViewState
// instead of resetting on remount.
export default function CustomerTableFilters( {filters, onFiltersChange} )
{
  return (
    <CardContent className='flex flex-wrap gap-3'>
      {FILTERS.map( ({id, label, width, options}) => (
        <FormControl key={id} size='small' sx={{ width }}>
          <InputLabel id={`customer-${id}-filter`}>{label}</InputLabel>
          <Select
            label={label}
            labelId={`customer-${id}-filter`}
            value={filters?.[id] ?? ''}
            onChange={e => onFiltersChange( {...filters, [id]: e.target.value} )}
          >
            {options.map( ([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem> )}
          </Select>
        </FormControl>
      ) )}
    </CardContent>
  )
}
