'use client'

import { useMemo } from 'react'

import Card from '@mui/material/Card'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

import classnames from 'classnames'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import CustomerShape, { assignShapes } from './CustomerShape'
import { PRODUCT_SORTS, ProductHeader, ProductLabel } from './productLabel'
import styles from './PlanPanel.module.css'
import { customerIdOf, customerNameOf, monthDay, SHEETS, sheetCustomers, trackingRows } from './trackingSheet'

const SORTS = {...PRODUCT_SORTS, size: r => r.size, due: r => r.due}

// Inline, to win over the table's own cell height
const CELL = {blockSize: 'auto', paddingBlock: '0.375rem'}

// The Pipeline page's Plan tab: a tracking sheet for one phase, CNC or
// Gluing, to print and cross off by hand. A row per product (Gluing) or
// frame size (CNC, as those are cut alike), with an empty shape for each
// Piece still to go through the phase - every customer having a shape of
// their own, named in the key above; dates over the shapes, if wanted,
// tell one's Orders apart. `pieces` are those passing the page's
// filters; `allPieces` every one, so that filtering doesn't change which
// shape is whose. `plan` is {sheet, dates}, changed by onPlan( partial ).
export default function PlanPanel( {pieces, allPieces, plan, onPlan, label, onLabel} )
{
  const rows = useMemo( () => trackingRows( pieces, plan.sheet ), [pieces, plan.sheet] )
  const shapes = useMemo( () => assignShapes( allPieces.filter( p => p.phase !== 'Ready' ).map( customerIdOf ) ), [allPieces] )
  const customers = useMemo( () => sheetCustomers( rows ), [rows] )
  const {sorted, sort, onSort} = useSort( rows, SORTS, {id: 'due', desc: false} )
  const cnc = 'CNC' === plan.sheet

  return (
    <div className='flex flex-col gap-4'>
      {/* Only while this tab is showing: the other tabs print portrait */}
      <style>{'@page { size: landscape; margin: 0.4in; }'}</style>
      <ToggleButtonGroup exclusive size='small' color='primary' value={plan.sheet} onChange={(e, sheet) => sheet && onPlan( {sheet} )} aria-label='Tracking sheet' className='print-hide'>
        {Object.keys( SHEETS ).map( s => <ToggleButton key={s} value={s}>{s}</ToggleButton> )}
      </ToggleButtonGroup>
      <Card>
        {customers.length > 0 && (
          <div className={classnames( 'grid gap-x-4 gap-y-1 p-4', styles.key )} style={{gridTemplateColumns: 'repeat( auto-fill, minmax( 220px, 1fr ) )'}}>
            {customers.map( c => (
              <div key={c.id} className='flex items-center gap-2 break-inside-avoid'>
                <CustomerShape shape={shapes[c.id]} size={22} />
                <Typography variant='caption' component='span' color='text.secondary' className='mis-1'>{c.name}</Typography>
              </div>
            ) )}
          </div>
        )}
        <div className={classnames( 'overflow-x-auto', styles.columns )}>
          <table className={classnames( tableStyles.table, {[styles.sizes]: cnc} )}>
            <thead>
              <tr>
                {cnc
                  ? <SortHeader id='size' sort={sort} onSort={onSort}>Size</SortHeader>
                  : <ProductHeader label={label} onLabel={onLabel} sort={sort} onSort={onSort} />}
                <SortHeader id='due' sort={sort} onSort={onSort}>
                  Complete
                  <ToggleButton
                    size='small'
                    color='primary'
                    value='dates'
                    selected={plan.dates}
                    onChange={() => onPlan( {dates: !plan.dates} )}
                    onClick={e => e.stopPropagation()}   // not a click to sort
                    className='print-hide mis-3 plb-0.5 pli-2'
                  >
                    Due dates
                  </ToggleButton>
                </SortHeader>
              </tr>
            </thead>
            <tbody>
              {!sorted.length && <tr><td colSpan={2} className='text-center'>Nothing left for {plan.sheet}</td></tr>}
              {sorted.map( r => (
                <tr key={r.id} className='break-inside-avoid'>
                  <td className='whitespace-normal' style={CELL}>
                    {cnc ? <span className='font-medium text-textPrimary'>{r.size}</span> : <ProductLabel product={r} label={label} />}
                  </td>
                  <td className='whitespace-normal' style={CELL}>
                    {r.pieces.map( p => (
                      <span key={p.id} className='inline-block mie-1.5'>
                        <CustomerShape
                          shape={shapes[customerIdOf( p )]}
                          text={plan.dates ? monthDay( p.Order.shipDate ) : null}
                          title={`${customerNameOf( p )} #${p.orderId}`}
                        />
                      </span>
                    ) )}
                  </td>
                </tr>
              ) )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
