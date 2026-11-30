'use client'

import { useMemo, useState, useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import TablePagination from '@mui/material/TablePagination'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import classnames from 'classnames'
import { rankItem } from '@tanstack/match-sorter-utils'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
} from '@tanstack/react-table'

import { combineOrders, deleteOrders } from '@/db/actions/order'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import { useTableViewState } from '@/hooks/useTableViewState'
import CarrierIcon from '@/components/CarrierIcon'
import CustomerName from '@/components/CustomerName'
import { customerContactName, customerDisplayName, customerFullName } from '@/utils/customerName'
import { multiFieldFuzzyFilter } from '@/utils/multiFieldFuzzyFilter'
import tableStyles from '@core/styles/table.module.css'
import { useConfirm } from '@/contexts/confirmContext'
import ChannelOrderRef from '../channel-orders/ChannelOrderRef'
import { channelLabel, channelOrderText, shipDateText } from '../channel-orders/channelOrderFormat'

// An Order's status is its fulfillment (utils/shipments.js's
// orderFulfillment()), least to most along - 'open' is none yet
const STATUS_ORDER = ['open', 'in fulfillment', 'partly shipped', 'shipped']
const STATUS_LABELS = {open: 'Open', 'in fulfillment': 'In fulfillment', 'partly shipped': 'Partly shipped', shipped: 'Shipped'}
const STATUS_COLORS = {open: 'secondary', 'in fulfillment': 'info', 'partly shipped': 'warning', shipped: 'success'}

const orderStatus = order => order.fulfillmentStatus ?? 'open'

// The Channel filter's value for orders from no channel - not a channel
// name, so it can't collide with one.
const DIRECT = '!direct'

const matchesChannel = ( order, channel ) =>
  !channel || (channel === DIRECT ? !order.ChannelOrders.length : order.ChannelOrders.some( c => c.channel === channel ))

// Nothing computes these for now (docs/adr/0008) - hidden until something does
const HIDDEN_COLUMNS = {projectedCompletionDate: false, groutingDay: false}

const DEFAULT_VIEW = {
  sorting: [{id: 'shipDate', desc: false}],
  pagination: {pageIndex: 0, pageSize: 10},
  globalFilter: '',
  filters: {status: '', channel: ''},
}

// A customer's two names, and each source, are matched separately - see multiFieldFuzzyFilter()
const fuzzyFilter = (row, columnId, value, addMeta) => {
  const itemRank = 'customer' === columnId
    ? multiFieldFuzzyFilter( [customerDisplayName( row.original.Customer ), customerContactName( row.original.Customer )], value )
    : 'source' === columnId
      ? multiFieldFuzzyFilter( row.original.ChannelOrders.length ? row.original.ChannelOrders.map( channelOrderText ) : ['Direct'], value )
      : rankItem( row.getValue( columnId ), value )

  addMeta( {itemRank} )

  return itemRank.passed
}

// Same markers as the Pipeline page's; a default date is just greyed
const ORIGIN_MARKERS = {
  explicit: {icon: 'ri-checkbox-circle-fill', className: 'text-success', label: 'Committed'},
  computed: {icon: 'ri-time-line', className: 'text-textSecondary', label: 'Projected'},
}

const plural = n => `${n} order${n === 1 ? '' : 's'}`
const withCount = (label, n) => n ? `${label} (${n})` : label

const columnHelper = createColumnHelper()

// Why the selected orders can't be combined, if they can't (the server
// checks the same - libs/orderLines.js's combineOrders()).
function whyNotCombine( orders )
{
  if( orders.length < 2 )
    return 'Select two or more orders of one customer'

  if( new Set( orders.map( o => o.customerId ) ).size > 1 )
    return 'Only one customer\'s orders can be combined'

  if( orders.some( o => o.fulfillmentStatus === 'shipped' || o.fulfillmentStatus === 'partly shipped' ) )
    return 'Shipped orders can\'t be combined'

  return null
}

export default function OrdersListTable( {orderData} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const confirm = useConfirm()
  const [rowSelection, setRowSelection] = useState( {} )
  const { view, updateView, onSortingChange, onPaginationChange } = useTableViewState( 'orders', DEFAULT_VIEW )

  const filters = {...DEFAULT_VIEW.filters, ...view.filters}

  const channels = useMemo( () => [...new Set( orderData.flatMap( o => o.ChannelOrders.map( c => c.channel ) ) )].sort(), [orderData] )

  const filteredData = useMemo(
    () => orderData.filter( o => (!filters.status || orderStatus( o ) === filters.status) && matchesChannel( o, filters.channel ) ),
    [orderData, filters.status, filters.channel]
  )

  // Each batch action ends the same way: clear the selection, say what
  // happened, and reload.
  function act( work, success )
  {
    startTransition( async () => {
      const result = await work()

      if( result.error )
        return toast.error( result.error )

      toast.success( typeof success === 'function' ? success( result ) : success )
      announceNavCountsChanged()
      setRowSelection( {} )
      router.refresh()
    } )
  }

  async function handleDelete( orders )
  {
    const what = orders.length === 1 ? `order #${orders[0].id}` : plural( orders.length )

    if( !await confirm( `Delete ${what}? This removes their Pieces and cannot be undone. Channel orders they came from go back to review.`, {confirmText: 'Delete', destructive: true} ) )
      return

    act( () => deleteOrders( orders.map( o => o.id ) ), `Deleted ${what}` )
  }

  async function handleCombine()
  {
    const [into] = [...selectedOrders].sort( (a, b) => a.id - b.id )

    if( !await confirm( `Combine ${plural( selectedOrders.length )} into Order #${into.id}? Their products, pieces and channel orders move to it, and the others are deleted.`, {confirmText: 'Combine'} ) )
      return

    act( () => combineOrders( selectedOrders.map( o => o.id ) ), result => `Combined into Order #${result.orderId}` )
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
            inputProps={{'aria-label': 'Select all orders'}}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            size='small'
            checked={row.getIsSelected()}
            onClick={e => e.stopPropagation()}
            onChange={row.getToggleSelectedHandler()}
            inputProps={{'aria-label': 'Select order'}}
          />
        )
      } ),
      columnHelper.accessor( 'id', {
        header: 'Order',

        // Also its own link (not just relying on the row click below) -
        // keeps this keyboard-focusable and openable in a new tab.
        cell: ({ row }) => <Link href={`/orders/${row.original.id}`}>#{row.original.id}</Link>
      } ),

      columnHelper.accessor( o => customerFullName( o.Customer ), {
        id: 'customer',
        header: 'Customer',
        cell: ({ row }) => <CustomerName customer={row.original.Customer} />
      } ),
      columnHelper.accessor( o => o.ChannelOrders.map( channelOrderText ).join( ' ' ) || 'Direct', {
        id: 'source',
        header: 'Source',
        sortingFn: 'alphanumeric',
        cell: ({ row }) => row.original.ChannelOrders.length
          ? (
            <div className='flex flex-col gap-1'>
              {row.original.ChannelOrders.map( c => <ChannelOrderRef key={c.id} order={c} /> )}
            </div>
          )
          : <Typography className='font-medium' color='text.primary'>Direct</Typography>
      } ),
      columnHelper.accessor( 'unitCount', {
        header: 'Items',
        cell: ({ row }) => (
          <Tooltip title={`${row.original.itemCount} product${row.original.itemCount === 1 ? '' : 's'}`}>
            <Typography>{row.original.unitCount}</Typography>
          </Tooltip>
        )
      } ),
      columnHelper.accessor( 'shipDate', {
        header: 'Ship by',
        cell: ({ row }) => {
          const o = row.original
          const marker = ORIGIN_MARKERS[o.shipDateOrigin]
          const methods = [...new Set( o.ChannelOrders.map( c => c.shippingMethod ).filter( Boolean ) )]

          return (
            <div className='flex items-center gap-2'>
              <Typography className='whitespace-nowrap' color={o.shipDateOrigin === 'default' ? 'text.secondary' : undefined}>{shipDateText( o.shipDate )}</Typography>
              {marker && (
                <Tooltip title={marker.label}>
                  <i className={classnames( marker.icon, marker.className, 'text-lg' )} role='img' aria-label={marker.label} />
                </Tooltip>
              )}
              {methods.map( m => <CarrierIcon key={m} method={m} /> )}
            </div>
          )
        }
      } ),
      columnHelper.accessor( 'projectedCompletionDate', {
        header: 'Projected',
        cell: ({ row }) => <Typography>{row.original.projectedCompletionDate || '—'}</Typography>
      } ),
      columnHelper.accessor( o => o.GroutingDay?.date, {
        id: 'groutingDay',
        header: 'Grouting Day',
        cell: ({ row }) => <Typography>{row.original.GroutingDay?.date || '—'}</Typography>
      } ),
      columnHelper.accessor( o => STATUS_ORDER.indexOf( orderStatus( o ) ), {
        id: 'fulfillment',
        header: 'Status',
        enableGlobalFilter: false,   // its value is only a sort position
        cell: ({ row }) => {
          const status = orderStatus( row.original )
          const {completedOn} = row.original

          return (
            <Chip
              size='small'
              variant='tonal'
              color={STATUS_COLORS[status]}
              label={completedOn ? `${STATUS_LABELS[status]} ${completedOn}` : STATUS_LABELS[status]}
            />
          )
        }
      } ),
      columnHelper.accessor( 'actions', {
        header: 'Actions',
        cell: ({ row }) => (

          // Row itself navigates on click (see the <tr onClick> below) -
          // stopPropagation here so these buttons don't also trigger it.
          <div className='flex items-center' onClick={e => e.stopPropagation()}>
            <IconButton size='small' component={Link} href={`/orders/${row.original.id}/edit`}>
              <i className='ri-edit-box-line text-[22px] text-textSecondary' />
            </IconButton>
            <IconButton size='small' disabled={isPending} onClick={() => handleDelete( [row.original] )}>
              <i className='ri-delete-bin-7-line text-[22px] text-textSecondary' />
            </IconButton>
          </div>
        ),
        enableSorting: false
      } ),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isPending]
  )

  const table = useReactTable({
    data: filteredData,
    columns,
    filterFns: { fuzzy: fuzzyFilter },

    // Clearing a column's sort goes back to the default one, not to none
    state: { sorting: view.sorting.length ? view.sorting : DEFAULT_VIEW.sorting, pagination: view.pagination, globalFilter: view.globalFilter, rowSelection, columnVisibility: HIDDEN_COLUMNS },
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
  })

  // Selected rows still shown (a filter or search can hide some). Only one
  // customer's orders, none shipped, can be combined.
  const selectedOrders = table.getFilteredSelectedRowModel().rows.map( r => r.original )
  const combineBlocker = whyNotCombine( selectedOrders )

  return (
    <Card>
      <CardHeader title='Orders' className='pbe-4' />
      <Divider />
      <div className='flex justify-between flex-col items-start sm:flex-row sm:items-center gap-y-4 p-5'>
        <div className='flex flex-wrap items-center gap-4'>
          <TextField
            size='small'
            value={view.globalFilter ?? ''}
            onChange={e => updateView( {globalFilter: e.target.value} )}
            placeholder='Search Orders'
            className='max-sm:is-full'
          />
          <TextField
            select
            size='small'
            label='Status'
            value={filters.status}
            onChange={e => updateView( {filters: {...filters, status: e.target.value}} )}
            className='min-is-[140px]'
          >
            <MenuItem value=''>All</MenuItem>
            {STATUS_ORDER.map( s => <MenuItem key={s} value={s}>{STATUS_LABELS[s]}</MenuItem> )}
          </TextField>
          <TextField
            select
            size='small'
            label='Channel'
            value={filters.channel}
            onChange={e => updateView( {filters: {...filters, channel: e.target.value}} )}
            className='min-is-[160px]'
          >
            <MenuItem value=''>All</MenuItem>
            <MenuItem value={DIRECT}>Direct</MenuItem>
            {channels.length > 0 && <Divider />}
            {channels.map( c => <MenuItem key={c} value={c}>{channelLabel( c )}</MenuItem> )}
          </TextField>
        </div>
        <div className='flex flex-wrap gap-4 max-sm:is-full'>
          <Tooltip title={combineBlocker ?? 'Merge the selected orders into the oldest'}>
            <span>
              <Button
                variant='outlined'
                color='secondary'
                disabled={isPending || !!combineBlocker}
                onClick={handleCombine}
                startIcon={<i className='ri-merge-cells-horizontal' />}
              >
                {withCount( 'Combine', selectedOrders.length >= 2 ? selectedOrders.length : 0 )}
              </Button>
            </span>
          </Tooltip>
          <Button
            variant='outlined'
            color='error'
            disabled={isPending || !selectedOrders.length}
            onClick={() => handleDelete( selectedOrders )}
            startIcon={<i className='ri-delete-bin-7-line' />}
          >
            {withCount( 'Delete', selectedOrders.length )}
          </Button>
          <Button
            variant='contained'
            component={Link}
            href='/orders/new'
            startIcon={<i className='ri-add-line' />}
          >
            New Order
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
                    {header.isPlaceholder ? null : (
                      <div
                        className={classnames( {
                          'flex items-center': header.column.getIsSorted(),
                          'cursor-pointer select-none': header.column.getCanSort()
                        } )}
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender( header.column.columnDef.header, header.getContext() )}
                        {{
                          asc: <i className='ri-arrow-up-s-line text-xl' />,
                          desc: <i className='ri-arrow-down-s-line text-xl' />
                        }[header.column.getIsSorted()] ?? null}
                      </div>
                    )}
                  </th>
                ) )}
              </tr>
            ) )}
          </thead>
          {table.getFilteredRowModel().rows.length === 0 ? (
            <tbody>
              <tr>
                <td colSpan={table.getVisibleFlatColumns().length} className='text-center'>
                  No orders found
                </td>
              </tr>
            </tbody>
          ) : (
            <tbody>
              {table.getRowModel().rows.slice( 0, table.getState().pagination.pageSize ).map( row => (
                <tr
                  key={row.id}
                  className='cursor-pointer hover:bg-actionHover'
                  onClick={() => router.push( `/orders/${row.original.id}` )}
                >
                  {row.getVisibleCells().map( cell => (
                    <td key={cell.id} className={cell.column.id === 'select' ? 'is-[1%]' : undefined}>{flexRender( cell.column.columnDef.cell, cell.getContext() )}</td>
                  ) )}
                </tr>
              ) )}
            </tbody>
          )}
        </table>
      </div>
      <TablePagination
        rowsPerPageOptions={[10, 25, 50]}
        component='div'
        className='border-bs'
        count={table.getFilteredRowModel().rows.length}
        rowsPerPage={table.getState().pagination.pageSize}
        page={table.getState().pagination.pageIndex}
        onPageChange={(_, page) => table.setPageIndex( page )}
        onRowsPerPageChange={e => table.setPageSize( Number( e.target.value ) )}
      />
    </Card>
  )
}
