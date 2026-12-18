'use client'

import { useMemo, useState, useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import TablePagination from '@mui/material/TablePagination'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import classnames from 'classnames'
import { rankItem } from '@tanstack/match-sorter-utils'
import {
  createColumnHelper, flexRender, getCoreRowModel, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable,
} from '@tanstack/react-table'

import SearchField from '@/components/SearchField'
import { deleteShipments, markShipments } from '@/db/actions/shipment'
import { useConfirm } from '@/contexts/confirmContext'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import { useTableViewState } from '@/hooks/useTableViewState'
import tableStyles from '@core/styles/table.module.css'
import { MARKABLE_STEPS, SHIPMENT_STEPS, STEP_COLORS, TRANSPORT_MODES, TRANSPORT_MODE_LABELS, whyNotMark } from '@/utils/shipments'
import CustomerName from '@/components/CustomerName'
import { customerContactName, customerDisplayName, customerFullName } from '@/utils/customerName'
import { multiFieldFuzzyFilter } from '@/utils/multiFieldFuzzyFilter'
import MarkShipmentDialog from './MarkShipmentDialog'

const STEPS = [...SHIPMENT_STEPS.map( s => s.step ), 'Done']

const DEFAULT_VIEW = {
  sorting: [{id: 'id', desc: true}],
  pagination: {pageIndex: 0, pageSize: 25},
  globalFilter: '',
  filters: {step: 'open', mode: ''},
}

// A customer's two names are matched separately - see multiFieldFuzzyFilter()
const fuzzyFilter = (row, columnId, value, addMeta) => {
  const itemRank = 'customer' === columnId
    ? multiFieldFuzzyFilter( [customerDisplayName( row.original.Order?.Customer ), customerContactName( row.original.Order?.Customer )], value )
    : rankItem( row.getValue( columnId ), value )

  addMeta( {itemRank} )

  return itemRank.passed
}

const columnHelper = createColumnHelper()

const plural = n => `${n} shipment${n === 1 ? '' : 's'}`
const withCount = (label, n) => n ? `${label} (${n})` : label

// Every Order's Shipments in one queue - by default those not yet handed
// off, filterable by step and transport mode. A row opens its Order,
// where the Shipment is worked (see OrderShipments.jsx). Selected rows
// can be marked as Packed, Paperwork done or Handed off together (each
// with any earlier step not yet done, all at one time), or deleted -
// each acting on those selected that it can.
export default function ShipmentsListTable( {shipments} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const [rowSelection, setRowSelection] = useState( {} )
  const [markMenu, setMarkMenu] = useState( null )   // the Mark as button, while its menu is open
  const [marking, setMarking] = useState( null )   // the step (of SHIPMENT_STEPS) being marked
  const { view, updateView, onSortingChange, onPaginationChange } = useTableViewState( 'shipments', DEFAULT_VIEW )
  const filters = {...DEFAULT_VIEW.filters, ...view.filters}

  const filtered = useMemo(
    () => shipments.filter( s => (
      (filters.step === '' || (filters.step === 'open' ? s.step !== 'Done' : s.step === filters.step))
      && (!filters.mode || (filters.mode === 'none' ? !s.transportMode : s.transportMode === filters.mode))
    ) ),
    [shipments, filters.step, filters.mode]
  )

  // Each batch action ends the same way: clear the selection, say what
  // happened (and what couldn't be done), and reload.
  function act( work, done )
  {
    startTransition( async () => {
      const result = await work()

      if( result.error )
        return toast.error( result.error )

      const {total, failed, failures} = result

      failed
        ? toast.warning( <>{done} {total - failed} of {plural( total )}:{failures.map( f => <div key={f}>{f}</div> )}</> )
        : toast.success( `${done} ${plural( total )}` )

      announceNavCountsChanged()
      setRowSelection( {} )
      setMarking( null )
      router.refresh()
    } )
  }

  async function handleDelete()
  {
    if( !await confirm( `Delete ${plural( deletable.length )}? Their products go back to being unshipped.`, {confirmText: 'Delete', destructive: true} ) )
      return

    act( () => deleteShipments( deletable.map( s => s.id ) ), 'Deleted' )
  }

  const columns = useMemo(
    () => [
      columnHelper.display( {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            size='small'
            checked={table.getIsAllRowsSelected()}
            indeterminate={table.getIsSomeRowsSelected()}
            onChange={table.getToggleAllRowsSelectedHandler()}
            inputProps={{'aria-label': 'Select all shipments'}}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            size='small'
            checked={row.getIsSelected()}
            onClick={e => e.stopPropagation()}
            onChange={row.getToggleSelectedHandler()}
            inputProps={{'aria-label': 'Select shipment'}}
          />
        ),
      } ),
      columnHelper.accessor( 'id', {
        header: 'Shipment',
        cell: ({getValue}) => <Typography>#{getValue()}</Typography>,
      } ),
      columnHelper.accessor( s => s.orderId, {
        id: 'order',
        header: 'Order',
        cell: ({row}) => <Link href={`/orders/${row.original.orderId}#shipment-${row.original.id}`}>#{row.original.orderId}</Link>,
      } ),
      columnHelper.accessor( s => customerFullName( s.Order?.Customer ), {
        id: 'customer',
        header: 'Customer',
        cell: ({row}) => <CustomerName customer={row.original.Order?.Customer} />,
      } ),
      columnHelper.accessor( s => STEPS.indexOf( s.step ), {
        id: 'step',
        header: 'Step',
        cell: ({row}) => <Chip size='small' variant='tonal' color={STEP_COLORS[row.original.step]} label={row.original.step === 'Done' ? 'Handed off' : row.original.step} />,
      } ),
      columnHelper.accessor( s => TRANSPORT_MODE_LABELS[s.transportMode] ?? '', {
        id: 'mode',
        header: 'Transport',
        cell: ({getValue}) => getValue() || <Typography color='text.secondary'>Not decided</Typography>,
      } ),
      columnHelper.accessor( s => [s.carrier, s.service, s.tracking].filter( Boolean ).join( ' ' ), {
        id: 'carrier',
        header: 'Carrier',
        cell: ({row}) => (
          <div className='flex flex-col'>
            <Typography noWrap>{[row.original.carrier, row.original.service].filter( Boolean ).join( ' · ' ) || '—'}</Typography>
            {row.original.tracking && <Typography variant='body2' color='text.secondary' noWrap>{row.original.tracking}</Typography>}
          </div>
        ),
      } ),
      columnHelper.accessor( s => s.Lines.map( l => `${l.quantity} × ${l.Product?.sku ?? ''}` ).join( ', ' ), {
        id: 'products',
        header: 'Products',
        enableSorting: false,
        cell: ({getValue}) => <Typography variant='body2' className='whitespace-normal'>{getValue()}</Typography>,
      } ),
      columnHelper.accessor( 'createdOn', {
        header: 'Created',
        cell: ({getValue}) => <Typography noWrap>{getValue()}</Typography>,
      } ),
    ],
    []
  )

  const table = useReactTable( {
    data: filtered,
    columns,
    filterFns: {fuzzy: fuzzyFilter},
    state: {sorting: view.sorting, pagination: view.pagination, globalFilter: view.globalFilter, rowSelection},
    getRowId: row => String( row.id ),
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    globalFilterFn: fuzzyFilter,
    onSortingChange,
    onPaginationChange,
    onGlobalFilterChange: value => updateView( {globalFilter: value} ),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  } )

  const rows = table.getRowModel().rows

  // Selected rows still shown (a filter or search can hide some); each
  // action counts those it can act on.
  const selected = table.getFilteredSelectedRowModel().rows.map( r => r.original )
  const markable = step => selected.filter( s => !whyNotMark( s, step ) )
  const deletable = selected.filter( s => !s.packedAt )
  const markingIds = marking ? markable( marking.step ).map( s => s.id ) : []

  return (
    <Card>
      <CardHeader title='Shipments' subheader={`${table.getFilteredRowModel().rows.length} of ${shipments.length}`} className='pbe-4' />
      <Divider />
      <div className='flex justify-between flex-col items-start sm:flex-row sm:items-center gap-y-4 p-5'>
        <div className='flex flex-wrap items-center gap-4'>
          <SearchField
            value={view.globalFilter ?? ''}
            onChange={value => updateView( {globalFilter: value} )}
            placeholder='Search Shipments'
            className='max-sm:is-full'
          />
          <TextField
            select
            size='small'
            label='Step'
            value={filters.step}
            onChange={e => updateView( {filters: {...filters, step: e.target.value}} )}
            className='min-is-[180px]'
          >
            <MenuItem value='open'>Not handed off</MenuItem>
            <MenuItem value=''>All</MenuItem>
            {STEPS.map( s => <MenuItem key={s} value={s}>{s === 'Done' ? 'Handed off' : s}</MenuItem> )}
          </TextField>
          <TextField
            select
            size='small'
            label='Transport'
            value={filters.mode}
            onChange={e => updateView( {filters: {...filters, mode: e.target.value}} )}
            className='min-is-[180px]'
          >
            <MenuItem value=''>All</MenuItem>
            {TRANSPORT_MODES.map( m => <MenuItem key={m} value={m}>{TRANSPORT_MODE_LABELS[m]}</MenuItem> )}
            <MenuItem value='none'>Not decided</MenuItem>
          </TextField>
        </div>
        <div className='flex flex-wrap gap-4 max-sm:is-full'>
          <Button
            variant='outlined'
            color='secondary'
            disabled={isPending || !selected.length}
            onClick={e => setMarkMenu( e.currentTarget )}
            startIcon={<i className='ri-checkbox-circle-line' />}
            endIcon={<i className='ri-arrow-down-s-line' />}
          >
            {withCount( 'Mark as', selected.length )}
          </Button>
          <Menu anchorEl={markMenu} open={!!markMenu} onClose={() => setMarkMenu( null )}>
            {MARKABLE_STEPS.map( step => {
              const n = markable( step.step ).length
            const reasons = [...new Set( selected.map( s => whyNotMark( s, step.step ) ).filter( Boolean ) )]

              return (
                <MenuItem
                  key={step.step}
                  disabled={!n}
                  onClick={() => {
                    setMarkMenu( null )
                    setMarking( step )
                  }}
                >
                  <ListItemText
                    primary={step.action}
                    secondary={!reasons.length ? null
                    : selected.length === 1 ? reasons[0]
                      : `${n} of ${selected.length} can be${reasons.length === 1 ? `: ${reasons[0]}` : ''}`}
                  />
                </MenuItem>
              )
            } )}
          </Menu>
          <Button
            variant='outlined'
            color='error'
            disabled={isPending || !deletable.length}
            onClick={handleDelete}
            startIcon={<i className='ri-delete-bin-7-line' />}
          >
            {withCount( 'Delete', deletable.length )}
          </Button>
        </div>
      </div>
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            {table.getHeaderGroups().map( headerGroup => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map( header => (
                  <th key={header.id}>
                    <div
                      className={classnames( {
                        'flex items-center': header.column.getIsSorted(),
                        'cursor-pointer select-none': header.column.getCanSort(),
                      } )}
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      {flexRender( header.column.columnDef.header, header.getContext() )}
                      {{
                        asc: <i className='ri-arrow-up-s-line text-xl' />,
                        desc: <i className='ri-arrow-down-s-line text-xl' />,
                      }[header.column.getIsSorted()] ?? null}
                    </div>
                  </th>
                ) )}
              </tr>
            ) )}
          </thead>
          <tbody>
            {!rows.length && (
              <tr><td colSpan={columns.length} className='text-center'>No shipments found</td></tr>
            )}
            {rows.map( row => (
              <tr
                key={row.id}
                className='cursor-pointer hover:bg-actionHover'
                onClick={e => !e.target.closest( 'a, input' ) && router.push( `/orders/${row.original.orderId}#shipment-${row.original.id}` )}
              >
                {row.getVisibleCells().map( cell => (
                  <td key={cell.id} className={cell.column.id === 'select' ? 'is-[1%]' : undefined}>{flexRender( cell.column.columnDef.cell, cell.getContext() )}</td>
                ) )}
              </tr>
            ) )}
          </tbody>
        </table>
      </div>
      <TablePagination
        component='div'
        count={table.getFilteredRowModel().rows.length}
        rowsPerPage={table.getState().pagination.pageSize}
        page={table.getState().pagination.pageIndex}
        rowsPerPageOptions={[10, 25, 50, 100]}
        onPageChange={(_, page) => table.setPageIndex( page )}
        onRowsPerPageChange={e => table.setPageSize( Number( e.target.value ) )}
      />
      <MarkShipmentDialog
        open={marking !== null}
        title={marking && `Mark ${plural( markingIds.length )} ${marking.action.toLowerCase()}`}
        confirmText={marking && `Mark ${marking.action.toLowerCase()}`}
        disabled={isPending}
        onClose={() => setMarking( null )}
        onConfirm={at => act( () => markShipments( markingIds, marking.step, at ), `Marked ${marking.action.toLowerCase()}:` )}
      >
        {marking && `When were they ${marking.action.toLowerCase()}? Any earlier step not yet done is marked at the same time.`}
      </MarkShipmentDialog>
    </Card>
  )
}
