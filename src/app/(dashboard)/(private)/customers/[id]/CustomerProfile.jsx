import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import Typography from '@mui/material/Typography'

import { addressLines } from '@/utils/addresses'
import { customerContactName, customerDisplayName } from '@/utils/customerName'
import CustomAvatar from '@core/components/mui/Avatar'
import { emailMarketingLabel } from '../customerFormat'
import CustomerDetailActions from './CustomerDetailActions'

function Stat( {icon, value, label} )
{
  return (
    <div className='flex items-center gap-4'>
      <CustomAvatar variant='rounded' color='primary' skin='light'>
        <i className={icon} />
      </CustomAvatar>
      <div>
        <Typography variant='h5'>{value}</Typography>
        <Typography>{label}</Typography>
      </div>
    </div>
  )
}

// One labelled field, left out altogether when it has no value
function Detail( {label, children} )
{
  if( !children )
    return null

  return (
    <div className='flex flex-wrap gap-x-1.5'>
      <Typography className='font-medium' color='text.primary'>{label}:</Typography>
      <Typography component='div' className='min-is-0 [overflow-wrap:anywhere]'>{children}</Typography>
    </div>
  )
}

// Left-hand pane of the customer page: who they are and how to reach
// them, modeled on the template's apps/user/view UserDetails.
export default function CustomerProfile( {customer, orderCount, classCount} )
{
  const contactName = customerContactName( customer )
  const address = addressLines( customer.Address )
  const roles = customer.Roles || []

  return (
    <Card>
      <CardContent className='flex flex-col pbs-12 gap-6'>
        <div className='flex flex-col items-center gap-4'>
          <CustomAvatar skin='light' color='primary' size={120} variant='rounded' src={customer.thumbnailUrl ?? undefined}>
            <i className='ri-user-line text-6xl' />
          </CustomAvatar>
          <div className='flex flex-col items-center text-center'>
            <Typography variant='h5' className='[overflow-wrap:anywhere]'>{customerDisplayName( customer )}</Typography>
            {contactName && <Typography>{contactName}</Typography>}
          </div>
          {roles.length > 0 && (
            <div className='flex flex-wrap justify-center gap-1'>
              {roles.map( r => <Chip key={r.id} label={r.name} variant='tonal' size='small' /> )}
            </div>
          )}
        </div>
        <div className='flex items-center justify-around flex-wrap gap-4'>
          <Stat icon='ri-shopping-cart-2-line' value={orderCount} label={1 === orderCount ? 'Order' : 'Orders'} />
          <Stat icon='ri-graduation-cap-line' value={classCount} label={1 === classCount ? 'Class' : 'Classes'} />
        </div>
        <div>
          <Typography variant='h5'>Details</Typography>
          <Divider className='mlb-4' />
          <div className='flex flex-col gap-2'>
            <Detail label='Email'>{customer.email && <a href={`mailto:${customer.email}`}>{customer.email}</a>}</Detail>
            <Detail label='Phone'>{customer.phone}</Detail>
            <Detail label='Company'>{customer.company}</Detail>
            <Detail label='Website'>
              {customer.website && <a href={customer.website} target='_blank' rel='noreferrer'>{customer.website}</a>}
            </Detail>
            <Detail label='Address'>{address.length > 0 && address.map( (line, i) => <div key={i}>{line}</div> )}</Detail>
            <Detail label='Email Marketing'>
              {null != customer.acceptsEmailMarketing && (
                <Chip
                  label={emailMarketingLabel( customer.acceptsEmailMarketing )}
                  color={customer.acceptsEmailMarketing ? 'success' : 'secondary'}
                  variant='tonal'
                  size='small'
                />
              )}
            </Detail>
            <Detail label='Class Discount'>{null != customer.discountPercent && `${customer.discountPercent}%`}</Detail>
            <Detail label='Created'>{customer.createdOn}</Detail>
            {customer.notes && <Detail label='Notes'>{customer.notes}</Detail>}
          </div>
        </div>
        <div className='flex justify-center'>
          <CustomerDetailActions customer={customer} />
        </div>
      </CardContent>
    </Card>
  )
}
