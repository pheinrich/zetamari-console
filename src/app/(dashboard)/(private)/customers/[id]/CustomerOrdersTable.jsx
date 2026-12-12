'use client'

import { useState } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import CardContent from '@mui/material/CardContent'
import TablePagination from '@mui/material/TablePagination'
import Typography from '@mui/material/Typography'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'

const amount = n => Number( n.toFixed( 3 ) ).toLocaleString()

const productsText = order => order.lines.map( l => `${amount( l.quantity )} × ${l.sku ?? `#${l.productId}`}` ).join( ', ' )

const SORTS = {
  order: o => o.id,
  items: o => o.itemCount,
  products: productsText,
  orderDate: o => o.createdOn,
}

// A customer's Orders, as the Pipeline's Orders tab shows them - less
// the customer, and dated by when they were ordered: newest first,
// sortable, a page at a time. A row opens its Order.
export default function CustomerOrdersTable( {orders} )
{
  const router = useRouter()
  const {sorted, sort, onSort} = useSort( orders, SORTS, {id: 'orderDate', desc: true} )
  const [page, setPage] = useState( 0 )
  const [pageSize, setPageSize] = useState( 10 )

  // A new sort starts from its first page
  const sortBy = id => {
    onSort( id )
    setPage( 0 )
  }

  const shown = sorted.slice( page * pageSize, (page + 1) * pageSize )

  return (
    <Card>
      <CardHeader title='Order History' subheader={orders.length ? `${orders.length} order${orders.length === 1 ? '' : 's'}` : undefined} />
      {!orders.length ? (
        <CardContent>
          <Typography color='text.secondary'>No orders yet.</Typography>
        </CardContent>
      ) : (
        <>
          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <SortHeader id='order' sort={sort} onSort={sortBy}>Order</SortHeader>
                  <SortHeader id='items' sort={sort} onSort={sortBy}>Items</SortHeader>
                  <SortHeader id='products' sort={sort} onSort={sortBy}>Products</SortHeader>
                  <SortHeader id='orderDate' sort={sort} onSort={sortBy}>Order date</SortHeader>
                </tr>
              </thead>
              <tbody>
                {shown.map( o => (
                  <tr key={o.id} className='cursor-pointer hover:bg-actionHover' onClick={e => !e.target.closest( 'a' ) && router.push( `/orders/${o.id}` )}>
                    <td><Link href={`/orders/${o.id}`}>#{o.id}</Link></td>
                    <td className='whitespace-nowrap'>{amount( o.itemCount )}</td>
                    <td>
                      <Typography variant='body2' className='whitespace-normal'>{productsText( o ) || '—'}</Typography>
                    </td>
                    <td><Typography variant='body2' className='whitespace-nowrap'>{o.createdOn || '—'}</Typography></td>
                  </tr>
                ) )}
              </tbody>
              <tfoot>
                <tr className='border-bs font-medium'>
                  <td className='plb-3 pli-5'>Total</td>
                  <td className='plb-3 pli-4'>{amount( orders.reduce( (n, o) => n + o.itemCount, 0 ) )}</td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
          <TablePagination
            component='div'
            className='border-bs'
            count={orders.length}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[10, 25, 50]}
            onPageChange={(_, p) => setPage( p )}
            onRowsPerPageChange={e => {
              setPageSize( Number( e.target.value ) )
              setPage( 0 )
            }}
          />
        </>
      )}
    </Card>
  )
}
