'use client'

import { useMemo } from 'react'

import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid2'
import InputAdornment from '@mui/material/InputAdornment'
import Tab from '@mui/material/Tab'
import TabContext from '@mui/lab/TabContext'
import TabPanel from '@mui/lab/TabPanel'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import CustomTabList from '@core/components/mui/TabList'
import { useTableViewState } from '@/hooks/useTableViewState'
import { customerContactName, customerDisplayName } from '@/utils/customerName'
import OrdersPanel from './OrdersPanel'
import PhasesPanel from './PhasesPanel'
import PipelineStats from './PipelineStats'
import ProductsPanel from './ProductsPanel'
import ShipByFilter, { ANY_SHIP_BY, matchesShipBy, shipByLabel } from './ShipByFilter'

const TABS = [
  {value: 'orders', label: 'Orders', icon: 'ri-shopping-cart-2-line'},
  {value: 'products', label: 'Products', icon: 'ri-price-tag-3-line'},
  {value: 'phases', label: 'Phases', icon: 'ri-git-commit-line'},
]

const DEFAULT_VIEW = {tab: 'orders', search: '', shipBy: ANY_SHIP_BY}

const iso = date => `${date.getFullYear()}-${String( date.getMonth() + 1 ).padStart( 2, '0' )}-${String( date.getDate() ).padStart( 2, '0' )}`

// The search as lower-case words; a customer's line of an Order matches
// when every word is in its customer's company or name or the product's
// name or SKU - so "acme tile" finds Acme's tile.
const words = text => text.trim().toLowerCase().split( /\s+/ ).filter( Boolean )

function matches( typed, customer, product )
{
  if( !typed.length )
    return true

  const haystack = [customerDisplayName( customer ), customerContactName( customer ), product?.name, product?.sku]
    .filter( Boolean ).join( ' ' ).toLowerCase()

  return typed.every( w => haystack.includes( w ) )
}

// The Pipeline page: everything ordered and not yet shipped. Stats on the
// left; on the right, Orders, Products and Phases tabs, under a search and
// a Ship By filter that apply to all three (and the stats), and stay put
// moving between tabs.
export default function Pipeline( {orders, products, pieces} )
{
  const { view, updateView } = useTableViewState( 'pipeline', DEFAULT_VIEW )
  const shipBy = {...ANY_SHIP_BY, ...view.shipBy}
  const typed = useMemo( () => words( view.search ?? '' ), [view.search] )
  const tab = TABS.some( t => t.value === view.tab ) ? view.tab : 'orders'

  // Each Order's lines that pass both filters; an Order with none drops out
  const shown = useMemo( () => orders
    .filter( o => matchesShipBy( o.shipDate, shipBy ) )
    .map( o => ({...o, lines: o.lines.filter( l => matches( typed, o.Customer, products[l.productId] ) )}) )
    .filter( o => o.lines.length )
    .map( o => ({...o, itemCount: o.lines.reduce( (n, l) => n + l.quantity, 0 )}) ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [orders, products, typed, shipBy.mode, shipBy.from, shipBy.to] )

  const productRows = useMemo( () => {
    const byId = new Map()

    for( const o of shown )
      for( const l of o.lines )
      {
        const row = byId.get( l.productId ) ?? {...products[l.productId], id: l.productId, orderCount: 0, itemCount: 0, orders: []}

        row.orderCount += 1
        row.itemCount += l.quantity
        row.orders.push( {id: o.id, Customer: o.Customer, shipDate: o.shipDate, shipDateOrigin: o.shipDateOrigin, quantity: l.quantity} )
        byId.set( l.productId, row )
      }

    return [...byId.values()]
  }, [shown, products] )

  const shownPieces = useMemo( () => pieces.filter( p => matchesShipBy( p.Order?.shipDate, shipBy ) && matches( typed, p.Order?.Customer, p.Product ) ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pieces, typed, shipBy.mode, shipBy.from, shipBy.to] )

  const stats = useMemo( () => {
    const today = new Date()
    const todayIso = iso( today )
    const weekIso = iso( new Date( today.getFullYear(), today.getMonth(), today.getDate() + 7 ) )
    const dates = shown.map( o => o.shipDate ).filter( Boolean )

    return {
      allOrderCount: orders.length,
      orderCount: shown.length,
      partlyShipped: shown.filter( o => o.fulfillmentStatus === 'partly shipped' ).length,
      itemCount: shown.reduce( (n, o) => n + o.itemCount, 0 ),
      productCount: productRows.length,
      inProduction: shownPieces.filter( p => p.phase !== 'Ready' ).length,
      ready: shownPieces.filter( p => p.phase === 'Ready' ).length,
      overdue: dates.filter( d => d < todayIso ).length,
      dueThisWeek: dates.filter( d => d >= todayIso && d <= weekIso ).length,
      nextShipBy: dates.filter( d => d >= todayIso ).sort()[0] ?? null,
    }
  }, [orders, shown, productRows, shownPieces] )

  const filtered = typed.length > 0 || !matchesShipBy( null, shipBy )

  // What the printout says it shows: the tab, plus any search or Ship By filter
  const printFilters = [
    typed.length ? `matching "${view.search.trim()}"` : null,
    !matchesShipBy( null, shipBy ) ? shipByLabel( shipBy ) : null,
  ].filter( Boolean ).join( ', ' )

  return (
    <Grid container spacing={6}>
      <Grid size={{xs: 12, md: 4, lg: 3}} className='print-hide'>
        <PipelineStats stats={stats} filtered={filtered} />
      </Grid>
      <Grid size={{xs: 12, md: 8, lg: 9}}>
        <TabContext value={tab}>
          <div className='flex flex-col gap-6 print-area'>
            <div className='print-only'>
              <Typography variant='h5'>Pipeline: {TABS.find( t => t.value === tab ).label}</Typography>
              <Typography variant='body2'>
                {new Date().toLocaleDateString()}{printFilters ? ` · ${printFilters}` : ''}
              </Typography>
            </div>
            <div className='flex flex-wrap items-center justify-between gap-4 print-hide'>
              <CustomTabList onChange={(e, value) => updateView( {tab: value} )} variant='scrollable' pill='true'>
                {TABS.map( t => <Tab key={t.value} value={t.value} label={t.label} icon={<i className={t.icon} />} iconPosition='start' /> )}
              </CustomTabList>
              <div className='flex flex-wrap items-center gap-4 max-sm:is-full'>
                <TextField
                  size='small'
                  value={view.search ?? ''}
                  onChange={e => updateView( {search: e.target.value} )}
                  placeholder='Customer, company, product, SKU'
                  className='max-sm:is-full min-is-[260px]'
                  slotProps={{input: {startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment>}}}
                />
                <ShipByFilter value={shipBy} onChange={value => updateView( {shipBy: value} )} />
                <Button variant='outlined' color='secondary' startIcon={<i className='ri-printer-line' />} onClick={() => window.print()}>
                  Print
                </Button>
              </div>
            </div>
            <TabPanel value='orders' className='p-0'><OrdersPanel orders={shown} /></TabPanel>
            <TabPanel value='products' className='p-0'><ProductsPanel products={productRows} /></TabPanel>
            <TabPanel value='phases' className='p-0'><PhasesPanel pieces={shownPieces} /></TabPanel>
          </div>
        </TabContext>
      </Grid>
    </Grid>
  )
}
