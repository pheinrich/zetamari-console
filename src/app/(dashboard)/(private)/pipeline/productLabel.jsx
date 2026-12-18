'use client'

import Link from 'next/link'

import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

import { SortHeader } from '@/components/sortable'

// How the Pipeline page's lists of products name them - by name, SKU or
// both, as chosen in the Product column's header.

const LABELS = [
  {value: 'name', label: 'Name'},
  {value: 'sku', label: 'SKU'},
  {value: 'both', label: 'Both'},
]

// For useSort(): the Product column sorts by what it shows first
export const PRODUCT_SORTS = {
  name: p => p.name ?? p.sku,
  sku: p => p.sku ?? p.name,
}

const sortIdOf = label => 'sku' === label ? 'sku' : 'name'

export function ProductHeader( {label, onLabel, sort, onSort} )
{
  const sortId = sortIdOf( label )

  function changeLabel( value )
  {
    if( !value )   // the one already chosen was clicked
      return

    // Sorted by this column: keep it so, by what it now shows
    if( sort.id === sortId && sortIdOf( value ) !== sortId )
      onSort( sortIdOf( value ) )

    onLabel( value )
  }

  return (
    <SortHeader id={sortId} sort={sort} onSort={onSort}>
      Product
      <ToggleButtonGroup
        exclusive
        size='small'
        color='primary'
        value={label}
        onChange={(e, value) => changeLabel( value )}
        onClick={e => e.stopPropagation()}   // not a click to sort
        aria-label='Show products by'
        className='print-hide mis-3'
      >
        {LABELS.map( l => <ToggleButton key={l.value} value={l.value} className='plb-0.5 pli-2'>{l.label}</ToggleButton> )}
      </ToggleButtonGroup>
    </SortHeader>
  )
}

export function ProductLabel( {product, label} )
{
  const name = product.name ?? product.sku ?? `Product #${product.id}`

  return (
    <>
      <Link href={`/products/${product.id}`} className='font-medium text-textPrimary'>{'sku' === label ? product.sku ?? name : name}</Link>
      {'both' === label && product.sku && product.sku !== name && <Typography component='span' variant='caption' color='text.secondary' className='mis-2'>{product.sku}</Typography>}
    </>
  )
}
