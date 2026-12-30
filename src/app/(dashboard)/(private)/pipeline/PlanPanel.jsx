'use client'

import { useMemo } from 'react'

import Card from '@mui/material/Card'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'

import classnames from 'classnames'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import styles from './PlanPanel.module.css'
import { PRODUCT_SORTS, ProductHeader, ProductLabel } from './productLabel'
import { customerIdOf, forStudents, monthDay, SHEETS, sheetCustomers, STUDENTS, studentsOn, trackingRows } from './trackingSheet'

const SORTS = {...PRODUCT_SORTS, size: r => r.size, due: r => r.due, total: r => r.pieces.length}

// The Pipeline page's Plan tab: a tracking sheet for one phase, CNC or
// Gluing, to print and mark off by hand. A grid with a row per product
// (Gluing) or frame size (CNC, as those are cut alike) and a column per
// customer, counting the Pieces still to go through the phase - on paper,
// with a box each to check off - and if wanted when they're due. Rows are
// soonest due first until sorted otherwise. Orientation and pages per
// sheet are left to the browser's print dialog. `pieces` are those passing the page's filters;
// `plan` is {sheet, dates, students}, changed by onPlan( partial );
// `students` is whether class substrates are on it (see STUDENTS).
export default function PlanPanel( {pieces, plan, onPlan, label, onLabel} )
{
  const rows = useMemo( () => trackingRows( forStudents( pieces, {sheet: plan.sheet, students: plan.students} ), plan.sheet ), [pieces, plan.sheet, plan.students] )
  const customers = useMemo( () => sheetCustomers( rows ), [rows] )
  const {sorted, sort, onSort} = useSort( rows, SORTS, {id: 'due', desc: false} )
  const cnc = 'CNC' === plan.sheet

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap items-center gap-4 print-hide'>
        <ToggleButtonGroup exclusive size='small' color='primary' value={plan.sheet} onChange={(e, sheet) => sheet && onPlan( {sheet} )} aria-label='Tracking sheet'>
          {Object.keys( SHEETS ).map( s => <ToggleButton key={s} value={s}>{s}</ToggleButton> )}
        </ToggleButtonGroup>
        <ToggleButton size='small' color='primary' value='dates' selected={plan.dates} onChange={() => onPlan( {dates: !plan.dates} )}>
          Due dates
        </ToggleButton>
        <Tooltip title={cnc ? '' : 'Class substrates are never on the Gluing sheet'}>
          <span>
            <ToggleButtonGroup exclusive size='small' color='primary' disabled={!cnc} value={studentsOn( plan )} onChange={(e, students) => students && onPlan( {students} )} aria-label='Class substrates'>
              {Object.entries( STUDENTS ).map( ([value, text]) => <ToggleButton key={value} value={value}>{text}</ToggleButton> )}
            </ToggleButtonGroup>
          </span>
        </Tooltip>
      </div>
      <Card>
        <div className='overflow-x-auto'>
          <table className={classnames( tableStyles.table, styles.grid, {[styles.sizes]: cnc} )}>
            <thead>
              <tr>
                {cnc
                  ? <SortHeader id='size' sort={sort} onSort={onSort}>Size</SortHeader>
                  : <ProductHeader label={label} onLabel={onLabel} sort={sort} onSort={onSort} />}
                {customers.map( c => <th key={c.id} className={styles.customer}><span>{c.name}</span></th> )}
                <SortHeader id='total' sort={sort} onSort={onSort} className='text-center'>Total</SortHeader>
              </tr>
            </thead>
            <tbody>
              {!sorted.length && <tr><td colSpan={2} className='text-center'>Nothing left for {plan.sheet}</td></tr>}
              {sorted.map( r => (
                <tr key={r.id}>
                  <td className='whitespace-normal'>
                    {cnc ? <span className='font-medium text-textPrimary'>{r.size}</span> : <ProductLabel product={r} label={label} />}
                  </td>
                  {customers.map( c => (
                    <td key={c.id}><Count pieces={r.pieces.filter( p => customerIdOf( p ) === c.id )} dates={plan.dates} /></td>
                  ) )}
                  <td className='font-medium text-textPrimary'>{r.pieces.length}</td>
                </tr>
              ) )}
              {sorted.length > 0 && (
                <tr className={classnames( 'font-medium', styles.total )}>
                  <td>Total</td>
                  {customers.map( c => <td key={c.id}>{c.count}</td> )}
                  <td>{rows.reduce( (n, r) => n + r.pieces.length, 0 )}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

// A cell: on screen how many, with each date they're due under it (and
// how many are due then, where there's more than one); on paper a box to
// check off for each, by date if dates are shown
function Count( {pieces, dates} )
{
  if( !pieces.length )
    return null

  const byDate = new Map()

  for( const p of pieces )
  {
    const date = dates ? p.Order.shipDate ?? null : null

    byDate.set( date, (byDate.get( date ) ?? 0) + 1 )
  }

  return (
    <>
      <div className='print-hide'>
        <span className='font-medium text-textPrimary'>{pieces.length}</span>
        {[...byDate].filter( ([date]) => date ).map( ([date, count]) => (
          <div key={date} className={styles.date}>{monthDay( date )}{byDate.size > 1 && ` ×${count}`}</div>
        ) )}
      </div>
      <div className='print-only'>
        {[...byDate].map( ([date, count]) => (
          <div key={date ?? 'none'} className={styles.boxes}>
            {Array.from( {length: count}, (_, i) => <span key={i} className={styles.box} /> )}
            {date && <div className={styles.date}>{monthDay( date )}</div>}
          </div>
        ) )}
      </div>
    </>
  )
}
