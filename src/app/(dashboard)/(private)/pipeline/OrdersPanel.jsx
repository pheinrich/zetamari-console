'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import Card from '@mui/material/Card'
import Chip from '@mui/material/Chip'

import CustomerName from '@/components/CustomerName'
import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import { customerFullName } from '@/utils/customerName'
import { DateCell } from './PhasesPanel'

const amount = n => Number( n.toFixed( 3 ) ).toLocaleString()

const SORTS = {
  order: o => o.id,
  customer: o => customerFullName( o.Customer ),
  items: o => o.itemCount,
  shipBy: o => o.shipDate,
}

// The Pipeline page's Orders tab: each Order not yet shipped, with its
// items still to ship - soonest ship-by first. A row opens its Order.
export default function OrdersPanel( {orders} )
{
  const router = useRouter()
  const {sorted, sort, onSort} = useSort( orders, SORTS, {id: 'shipBy', desc: false} )

  return (
    <Card>
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <SortHeader id='order' sort={sort} onSort={onSort}>Order</SortHeader>
              <SortHeader id='customer' sort={sort} onSort={onSort}>Customer</SortHeader>
              <SortHeader id='items' sort={sort} onSort={onSort}>Items</SortHeader>
              <SortHeader id='shipBy' sort={sort} onSort={onSort}>Ship by</SortHeader>
            </tr>
          </thead>
          <tbody>
            {!sorted.length && <tr><td colSpan={4} className='text-center'>No orders to ship</td></tr>}
            {sorted.map( o => (
              <tr key={o.id} className='cursor-pointer hover:bg-actionHover' onClick={e => !e.target.closest( 'a' ) && router.push( `/orders/${o.id}` )}>
                <td><Link href={`/orders/${o.id}`}>#{o.id}</Link></td>
                <td><CustomerName customer={o.Customer} dense /></td>
                <td>
                  <div className='flex items-center gap-2'>
                    {amount( o.itemCount )}
                    {o.fulfillmentStatus === 'partly shipped' && <Chip size='small' variant='tonal' color='info' label='partly shipped' />}
                  </div>
                </td>
                <td><DateCell date={o.shipDate} origin={o.shipDateOrigin} /></td>
              </tr>
            ) )}
          </tbody>
          {sorted.length > 0 && (
            <tfoot>
              <tr className='border-bs font-medium'>
                <td className='plb-3 pli-5' colSpan={2}>Total</td>
                <td className='plb-3 pli-4'>{amount( sorted.reduce( (n, o) => n + o.itemCount, 0 ) )}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  )
}
