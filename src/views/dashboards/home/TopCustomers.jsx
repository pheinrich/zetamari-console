'use client'

import Link from 'next/link'

import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Typography from '@mui/material/Typography'

import classnames from 'classnames'

import CustomAvatar from '@core/components/mui/Avatar'
import { customerContactName, customerDisplayName } from '@/utils/customerName'
import { dollars, percentChange } from './format'

const COLORS = ['primary', 'success', 'info', 'warning', 'error', 'secondary']

const initials = name => name.split( /\s+/ ).filter( w => /^[a-z0-9]/i.test( w ) ).slice( 0, 2 ).map( w => w[0].toUpperCase() ).join( '' )

// Who bought most over the last 12 months, each against the 12 before -
// `customers` from readTopCustomers().
export default function TopCustomers( {customers} )
{
  return (
    <Card className='bs-full'>
      <CardHeader title='Top customers' subheader='Last 12 months' />
      <CardContent className='flex flex-col gap-[0.875rem]'>
        {!customers.length && <Typography color='text.secondary'>No sales in the last 12 months</Typography>}
        {customers.map( ({customer, amount, orderCount, previous}, index) => {
          const name = customerDisplayName( customer )
          const change = percentChange( amount, previous )

          return (
            <div key={customer.id} className='flex items-center gap-4'>
              <CustomAvatar skin='light' color={COLORS[index % COLORS.length]}>{initials( name )}</CustomAvatar>
              <div className='flex items-center justify-between is-full flex-wrap gap-x-4 gap-y-2'>
                <div className='flex flex-col gap-1'>
                  <div className='flex items-center gap-1'>
                    <Typography component={Link} href={`/customers/${customer.id}`} color='text.primary' className='font-medium'>{name}</Typography>
                    {change !== null && (
                      <div className='flex items-center gap-1'>
                        <i className={classnames( change >= 0 ? 'ri-arrow-up-s-line text-success' : 'ri-arrow-down-s-line text-error' )} />
                        <Typography color={change >= 0 ? 'success.main' : 'error.main'}>{Math.abs( change )}%</Typography>
                      </div>
                    )}
                  </div>
                  <Typography>
                    {orderCount} {orderCount === 1 ? 'order' : 'orders'}
                    {customerContactName( customer ) && ` · ${customerContactName( customer )}`}
                    {change === null && ' · new this year'}
                  </Typography>
                </div>
                <Typography color='text.primary' className='font-medium'>{dollars( amount )}</Typography>
              </div>
            </div>
          )
        } )}
      </CardContent>
    </Card>
  )
}
