'use client'

import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import { customerContactName, customerDisplayName } from '@/utils/customerName'

// A customer's name in a table: their company if they have one, with the
// person's name in a tooltip. Other props go to the Typography.
export default function CustomerName( {customer, ...props} )
{
  return (
    <Tooltip title={customerContactName( customer ) ?? ''}>
      <Typography component='span' className='inline-block align-middle max-is-full' {...props}>{customerDisplayName( customer )}</Typography>
    </Tooltip>
  )
}
