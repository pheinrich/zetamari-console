'use client'

import Link from 'next/link'

import Card from '@mui/material/Card'
import Typography from '@mui/material/Typography'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import { customerDisplayName } from '@/utils/customerName'
import { formatUnit } from '@/utils/units'
import { DateCell } from './PhasesPanel'
import { PRODUCT_SORTS, ProductHeader, ProductLabel } from './productLabel'

const amount = n => Number( n.toFixed( 3 ) ).toLocaleString()

const SORTS = {
  ...PRODUCT_SORTS,
  items: p => p.itemCount,
  shipBy: p => earliest( p )?.shipDate,
}

// The product's Order due soonest - whose ship-by date the row shows
const earliest = p => p.orders.filter( o => o.shipDate ).sort( (a, b) => a.shipDate.localeCompare( b.shipDate ) )[0] ?? null

const unitOf = p => p.units && p.units !== 'each' ? formatUnit( p.units ) : null

// Inline, to win over the table's own cell height and row lines: a
// product's Orders sit close under it, with a line only after the last
const PRODUCT_CELL = {blockSize: 'auto', paddingBlock: '0.625rem 0.125rem'}
const ORDER_CELL = {blockSize: 'auto', paddingBlock: '0.125rem'}
const NO_LINE = {borderBlockEnd: 'none'}

// The Pipeline page's Products tab: every product still to ship on some
// Order, with how much in all and the soonest ship-by date - most wanted
// first - and under each the Orders wanting it (its `orders`: [{id,
// Customer, shipDate, shipDateOrigin, quantity}]), soonest first. `label`
// is how products are named (productLabel.jsx); onLabel( value ) changes it.
export default function ProductsPanel( {products, label, onLabel} )
{
  const {sorted, sort, onSort} = useSort( products, SORTS, {id: 'items', desc: true} )

  return (
    <Card>
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <ProductHeader label={label} onLabel={onLabel} sort={sort} onSort={onSort} />
              <SortHeader id='items' sort={sort} onSort={onSort}>Items</SortHeader>
              <SortHeader id='shipBy' sort={sort} onSort={onSort}>Ship by</SortHeader>
            </tr>
          </thead>
          {!sorted.length && <tbody><tr><td colSpan={3} className='text-center'>No products to ship</td></tr></tbody>}
          {sorted.map( p => <ProductRows key={p.id} product={p} label={label} /> )}
          {sorted.length > 0 && (
            <tfoot>
              <tr className='font-medium'>
                <td className='plb-3 pli-5'>Total</td>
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

// One product and, under it, its Orders: each with its customer, how much
// of the product it still wants and its ship-by date, smaller but lined up
// with the product's own. A <tbody> to itself, so a printout doesn't
// split it between pages.
function ProductRows( {product, label} )
{
  const orders = [...product.orders].sort( (a, b) => (a.shipDate ?? '9999').localeCompare( b.shipDate ?? '9999' ) || a.id - b.id )
  const soonest = earliest( product )
  const unit = unitOf( product )

  return (
    <tbody className='border-be break-inside-avoid'>
      <tr style={NO_LINE}>
        <td className='whitespace-normal' style={PRODUCT_CELL}>
          <ProductLabel product={product} label={label} />
        </td>
        <td className='font-medium text-textPrimary' style={PRODUCT_CELL}>
          {amount( product.itemCount )}
          {unit && <Typography component='span' variant='body2' color='text.secondary'> {unit}</Typography>}
        </td>
        <td style={PRODUCT_CELL}>{soonest ? <DateCell date={soonest.shipDate} origin={soonest.shipDateOrigin} /> : '—'}</td>
      </tr>
      {orders.map( (o, i) => {
        const cell = i === orders.length - 1 ? {...ORDER_CELL, paddingBlock: '0.125rem 0.625rem'} : ORDER_CELL

        return (
          <tr key={o.id} style={NO_LINE}>
            <td className='whitespace-normal' style={cell}>
              <Typography variant='caption' color='text.secondary' component='div' className='pis-4'>
                <Link href={`/orders/${o.id}`}>#{o.id}</Link> {customerDisplayName( o.Customer )}
              </Typography>
            </td>
            <td style={cell}><Typography variant='caption' color='text.secondary'>{amount( o.quantity )}{unit && ` ${unit}`}</Typography></td>
            <td style={cell}><Typography variant='caption' color='text.secondary'>{o.shipDate ?? '—'}</Typography></td>
          </tr>
        )
      } )}
    </tbody>
  )
}
