'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'react-toastify'

import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import TablePagination from '@mui/material/TablePagination'
import TextField from '@mui/material/TextField'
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

import CustomerTableFilters from './CustomerTableFilters'
import { customerContactName, customerDisplayName, customerFullName, personName } from '@/utils/customerName'
import { deleteCustomer } from '@/db/actions/person'
import { useTableViewState } from '@/hooks/useTableViewState'
import { multiFieldFuzzyFilter } from '@/utils/multiFieldFuzzyFilter'
import CustomAvatar from '@core/components/mui/Avatar'
import tableStyles from '@core/styles/table.module.css'
import { useConfirm } from '@/contexts/confirmContext'

const DEFAULT_VIEW = {
  sorting: [],
  pagination: {pageIndex: 0, pageSize: 10},
  globalFilter: '',
  filters: {type: '', marketing: '', orders: '', classes: ''},
}

// The 'name' column is the one meaningfully free-text searched - rank
// name + email + phone + company + address as separate fields (see
// multiFieldFuzzyFilter's own doc comment for why NOT to concatenate them
// into one blob first - that let a query like "Katrak" match 88 unrelated
// customers by finding its letters scattered across a combined name+
// email+phone+address string), since a person is just as likely to be
// looked up by email, phone, company, or city as by name here. All other
// columns explicitly opt out of global filtering below
// (enableGlobalFilter: false) so TanStack's default
// getColumnCanGlobalFilter heuristic - which only inspects the FIRST
// row's value and silently drops a column from matching entirely if that
// value isn't a string/number - can't accidentally exclude a column (e.g.
// 'phone' when the first seeded customer has none) for every row.
const fuzzyFilter = (row, columnId, value, addMeta) => {
  const c = row.original

  const itemRank = 'name' === columnId
    ? multiFieldFuzzyFilter( [
      personName( c ), c.email, c.phone, c.company,
      c.Address?.street1, c.Address?.street2, c.Address?.city, c.Address?.state, c.Address?.postalCode, c.Address?.country,
    ], value )
    : rankItem( row.getValue( columnId ), value )

  addMeta( {itemRank} )

  return itemRank.passed
}

const DebouncedInput = ({ value: initialValue, onChange, debounce = 500, ...props }) => {
  const [value, setValue] = useState( initialValue )

  useEffect( () => { setValue( initialValue ) }, [initialValue] )
  useEffect( () => {
    const timeout = setTimeout( () => onChange( value ), debounce )

    return () => clearTimeout( timeout )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value] )

  return <TextField {...props} value={value} onChange={e => setValue( e.target.value )} size='small' />
}

const columnHelper = createColumnHelper()

export default function CustomersListTable( {customerData} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const confirm = useConfirm()
  const [data, setData] = useState( customerData )
  const [filteredData, setFilteredData] = useState( customerData )
  const { view, updateView, onSortingChange, onPaginationChange } = useTableViewState( 'customers', DEFAULT_VIEW )

  useEffect( () => { setData( customerData ) }, [customerData] )

  async function handleDelete( customer )
  {
    if( !await confirm( `Delete ${customerFullName( customer )}? This also removes their sources and class attendance history.`, {confirmText: 'Delete', destructive: true} ) )
      return

    startTransition( async () => {
      try
      {
        await deleteCustomer( customer.id )
        toast.success( 'Customer deleted' )
        router.refresh()
      }
      catch( err )
      {
        toast.error( 'Failed to delete the customer' )
      }
    })
  }

  const columns = useMemo(
    () => [
      columnHelper.accessor( c => customerFullName( c ), {
        id: 'name',
        header: 'Customer',
        cell: ({ row }) => (
          <div className='flex items-center gap-4'>
            <CustomAvatar skin='light' color='primary' size={38}>
              <i className='ri-user-line text-lg' />
            </CustomAvatar>
            <div className='flex flex-col'>
              <Typography component={Link} href={`/customers/${row.original.id}`} className='font-medium' color='text.primary'>
                {customerDisplayName( row.original )}
              </Typography>
              {customerContactName( row.original ) && <Typography variant='body2'>{customerContactName( row.original )}</Typography>}
              {row.original.email && <Typography variant='body2'>{row.original.email}</Typography>}
            </div>
          </div>
        ),
        enableGlobalFilter: true
      } ),
      columnHelper.accessor( 'Roles', {
        header: 'Roles',
        cell: ({ row }) => (row.original.Roles || []).length === 0
          ? <Typography color='text.secondary'>—</Typography>
          : (
            <div className='flex flex-wrap gap-1'>
              {row.original.Roles.map( r => <Chip key={r.id} label={r.name} variant='tonal' size='small' /> )}
            </div>
          ),
        enableGlobalFilter: false,
        enableSorting: false,
      } ),
      columnHelper.accessor( 'phone', {
        header: 'Phone',
        cell: ({ row }) => <Typography>{row.original.phone || '—'}</Typography>,
        enableGlobalFilter: false
      } ),
      columnHelper.accessor( 'orderCount', {
        header: 'Orders',
        cell: ({ row }) => (
          <Chip label={row.original.orderCount} variant='tonal' color={row.original.orderCount ? 'primary' : 'secondary'} size='small' />
        ),
        enableGlobalFilter: false
      } ),
      columnHelper.accessor( 'classCount', {
        header: 'Classes',
        cell: ({ row }) => (
          <Chip label={row.original.classCount} variant='tonal' color={row.original.classCount ? 'success' : 'secondary'} size='small' />
        ),
        enableGlobalFilter: false
      } ),
      columnHelper.accessor( 'createdOn', {
        header: 'Created',
        cell: ({ row }) => <Typography>{row.original.createdOn || '—'}</Typography>,
        enableGlobalFilter: false
      } ),
      columnHelper.accessor( 'actions', {
        header: 'Actions',
        cell: ({ row }) => (
          <div className='flex items-center'>
            <IconButton size='small' component={Link} href={`/customers/${row.original.id}/edit`}>
              <i className='ri-edit-box-line text-[22px] text-textSecondary' />
            </IconButton>
            <IconButton size='small' disabled={isPending} onClick={() => handleDelete( row.original )}>
              <i className='ri-delete-bin-7-line text-[22px] text-textSecondary' />
            </IconButton>
          </div>
        ),
        enableSorting: false,
        enableGlobalFilter: false
      } ),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isPending]
  )

  const table = useReactTable({
    data: filteredData,
    columns,
    filterFns: { fuzzy: fuzzyFilter },
    state: { sorting: view.sorting, pagination: view.pagination, globalFilter: view.globalFilter },
    globalFilterFn: fuzzyFilter,

    // Bypasses TanStack's default getColumnCanGlobalFilter heuristic,
    // which ANDs together with each column's own enableGlobalFilter
    // rather than being overridden by it - that default heuristic only
    // inspects the first row's raw getValue() and requires a
    // string/number, so it still excluded 'name' below even with
    // enableGlobalFilter: true set explicitly, since Customer has no real
    // .name field (getValue('name') is always undefined). Each column's
    // own enableGlobalFilter is now the sole authority.
    getColumnCanGlobalFilter: () => true,
    onSortingChange,
    onPaginationChange,
    onGlobalFilterChange: value => updateView( {globalFilter: value} ),
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  return (
    <Card>
      <CardHeader title='Filters' className='pbe-4' />
      <CustomerTableFilters
        customerData={data}
        setData={setFilteredData}
        filters={view.filters}
        onFiltersChange={filters => updateView( {filters} )}
      />
      <Divider />
      <div className='flex justify-between flex-col items-start sm:flex-row sm:items-center gap-y-4 p-5'>
        <DebouncedInput
          value={view.globalFilter ?? ''}
          onChange={value => updateView( {globalFilter: String( value )} )}
          placeholder='Search Customers'
          className='max-sm:is-full'
        />
        <Button
          variant='contained'
          component={Link}
          href='/customers/new'
          startIcon={<i className='ri-add-line' />}
          className='max-sm:is-full is-auto'
        >
          New Customer
        </Button>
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
                  No customers found
                </td>
              </tr>
            </tbody>
          ) : (
            <tbody>
              {table.getRowModel().rows.slice( 0, table.getState().pagination.pageSize ).map( row => (
                <tr key={row.id}>
                  {row.getVisibleCells().map( cell => (
                    <td key={cell.id}>{flexRender( cell.column.columnDef.cell, cell.getContext() )}</td>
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
