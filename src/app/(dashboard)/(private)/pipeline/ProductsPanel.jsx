'use client'

import { Fragment, useState } from 'react'

import Link from 'next/link'

import Card from '@mui/material/Card'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'

import CustomerName from '@/components/CustomerName'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import { formatUnit } from '@/utils/units'
import { DateCell } from './PhasesPanel'

const amount = n => Number( n.toFixed( 3 ) ).toLocaleString()

const SORTS = {
  product: p => p.name,
  sku: p => p.sku,
  orders: p => p.orderCount,
  items: p => p.itemCount,
  shipBy: p => earliest( p )?.shipDate,
}

// The product's Order due soonest - whose ship-by date the row shows
const earliest = p => p.orders.filter( o => o.shipDate ).sort( (a, b) => a.shipDate.localeCompare( b.shipDate ) )[0] ?? null

const unitOf = p => p.units && p.units !== 'each' ? formatUnit( p.units ) : null

// The Pipeline page's Products tab: every product still to ship on some
// Order, with how many Orders want it, how much in all and the soonest
// ship-by date among them - most wanted first. A row expands to the Orders wanting it (each with `orders`:
// [{id, Customer, shipDate, shipDateOrigin, quantity}]), soonest first.
export default function ProductsPanel( {products} )
{
  const {sorted, sort, onSort} = useSort( products, SORTS, {id: 'items', desc: true} )
  const [expanded, setExpanded] = useState( new Set() )

  function toggle( id )
  {
    setExpanded( prev => {
      const next = new Set( prev )

      next.has( id ) ? next.delete( id ) : next.add( id )

      return next
    } )
  }

  return (
    <Card>
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <SortHeader id='product' sort={sort} onSort={onSort}>Product</SortHeader>
              <SortHeader id='sku' sort={sort} onSort={onSort}>SKU</SortHeader>
              <SortHeader id='orders' sort={sort} onSort={onSort}>Orders</SortHeader>
              <SortHeader id='items' sort={sort} onSort={onSort}>Items</SortHeader>
              <SortHeader id='shipBy' sort={sort} onSort={onSort}>Ship by</SortHeader>
            </tr>
          </thead>
          <tbody>
            {!sorted.length && <tr><td colSpan={5} className='text-center'>No products to ship</td></tr>}
            {sorted.map( p => {
              const open = expanded.has( p.id )

              return (
                <Fragment key={p.id}>
                  <tr className='cursor-pointer hover:bg-actionHover' onClick={e => !e.target.closest( 'a' ) && toggle( p.id )}>
                    <td className='whitespace-normal'>
                      <div className='flex items-center gap-2'>
                        <IconButton size='small' aria-label={open ? 'Hide its orders' : 'Show its orders'} aria-expanded={open}>
                          <i className={`${open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} text-xl`} />
                        </IconButton>
                        <Link href={`/products/${p.id}`}>{p.name ?? `Product #${p.id}`}</Link>
                      </div>
                    </td>
                    <td className='whitespace-nowrap'>{p.sku}</td>
                    <td>{p.orderCount}</td>
                    <td>
                      {amount( p.itemCount )}
                      {unitOf( p ) && <Typography component='span' variant='body2' color='text.secondary'> {unitOf( p )}</Typography>}
                    </td>
                    <td>{earliest( p ) ? <DateCell date={earliest( p ).shipDate} origin={earliest( p ).shipDateOrigin} /> : '—'}</td>
                  </tr>
                  {open && <ProductOrders product={p} />}
                </Fragment>
              )
            } )}
          </tbody>
          {sorted.length > 0 && (
            <tfoot>
              <tr className='border-bs font-medium'>
                <td className='plb-3 pli-5' colSpan={2}>Total</td>
                <td className='plb-3 pli-4'>{sorted.reduce( (n, p) => n + p.orderCount, 0 )}</td>
                <td className='plb-3 pli-4'>{amount( sorted.reduce( (n, p) => n + p.itemCount, 0 ) )}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  )
}

// One product's Orders, as rows under its own, lined up with its columns:
// each Order and customer (indented under the product), how much of the
// product it still wants (under Items) and its ship-by date (under Ship by).
function ProductOrders( {product} )
{
  const orders = [...product.orders].sort( (a, b) => (a.shipDate ?? '9999').localeCompare( b.shipDate ?? '9999' ) || a.id - b.id )
  const unit = unitOf( product )

  return orders.map( o => (
    <tr key={o.id} className='bg-actionHover'>
      <td className='whitespace-normal'>
        <div className='flex items-center gap-3 pis-10'>
          <Link href={`/orders/${o.id}`}>#{o.id}</Link>
          <CustomerName customer={o.Customer} dense />
        </div>
      </td>
      <td />
      <td />
      <td>{amount( o.quantity )}{unit && <Typography component='span' variant='body2' color='text.secondary'> {unit}</Typography>}</td>
      <td><DateCell date={o.shipDate} origin={o.shipDateOrigin} /></td>
    </tr>
  ) )
}
