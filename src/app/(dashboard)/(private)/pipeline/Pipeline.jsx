'use client'

import { useMemo } from 'react'

import Button from '@mui/material/Button'
import Grid from '@mui/material/Grid2'
import Tab from '@mui/material/Tab'
import TabContext from '@mui/lab/TabContext'
import TabPanel from '@mui/lab/TabPanel'
import Typography from '@mui/material/Typography'

import SearchField from '@/components/SearchField'
import CustomTabList from '@core/components/mui/TabList'
import { useTableViewState } from '@/hooks/useTableViewState'
import { customerContactName, customerDisplayName } from '@/utils/customerName'
import OrdersPanel from './OrdersPanel'
import PhasesPanel from './PhasesPanel'
import PlanPanel from './PlanPanel'
import ProductsPanel from './ProductsPanel'
import ShipByFilter, { ANY_SHIP_BY, matchesShipBy, shipByLabel } from './ShipByFilter'
import { STUDENTS, studentsOn } from './trackingSheet'

const TABS = [
  {value: 'orders', label: 'Orders', icon: 'ri-shopping-cart-2-line'},
  {value: 'products', label: 'Products', icon: 'ri-price-tag-3-line'},
  {value: 'phases', label: 'Phases', icon: 'ri-git-commit-line'},
  {value: 'plan', label: 'Plan', icon: 'ri-list-check-3'},
]

// `productLabel` is how the Products and Plan tabs name them: 'name',
// 'sku' or 'both'. `plan` is the Plan tab's phase, whether its cells show
// due dates, and whether it has class substrates ('none', 'only' or 'all').
const DEFAULT_PLAN = {sheet: 'Gluing', dates: false, students: 'all'}
const DEFAULT_VIEW = {tab: 'orders', search: '', shipBy: ANY_SHIP_BY, productLabel: 'both', plan: DEFAULT_PLAN}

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

// The Pipeline page: everything ordered and not yet shipped, in Orders,
// Products, Phases and Plan tabs, under a search and a Ship By filter that
// apply to all of them and stay put moving between tabs. Its summary stats are on
// the home dashboard (views/dashboards/home).
export default function Pipeline( {orders, products, pieces} )
{
  const { view, updateView } = useTableViewState( 'pipeline', DEFAULT_VIEW )
  const shipBy = {...ANY_SHIP_BY, ...view.shipBy}
  const typed = useMemo( () => words( view.search ?? '' ), [view.search] )
  const tab = TABS.some( t => t.value === view.tab ) ? view.tab : 'orders'

  // Each Order's lines that pass both filters; an Order with none drops out.
  // `itemCount` is what's still to ship of them, `orderedCount` what was
  // ordered in all - of the whole Order, unless the search narrowed it to
  // some of its lines.
  const shown = useMemo( () => orders
    .filter( o => matchesShipBy( o.shipDate, shipBy ) )
    .map( o => {
      const lines = o.lines.filter( l => matches( typed, o.Customer, products[l.productId] ) )

      return {
        ...o,
        lines,
        itemCount: lines.reduce( (n, l) => n + l.quantity, 0 ),
        orderedCount: lines.length === o.lines.length ? o.orderedCount : lines.reduce( (n, l) => n + l.ordered, 0 ),
      }
    } )
    .filter( o => o.lines.length ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [orders, products, typed, shipBy.mode, shipBy.from, shipBy.to] )

  const productRows = useMemo( () => {
    const byId = new Map()

    for( const o of shown )
      for( const l of o.lines )
      {
        const row = byId.get( l.productId ) ?? {...products[l.productId], id: l.productId, itemCount: 0, orders: []}

        row.itemCount += l.quantity
        row.orders.push( {id: o.id, Customer: o.Customer, shipDate: o.shipDate, shipDateOrigin: o.shipDateOrigin, quantity: l.quantity} )
        byId.set( l.productId, row )
      }

    return [...byId.values()]
  }, [shown, products] )

  const shownPieces = useMemo( () => pieces.filter( p => matchesShipBy( p.Order?.shipDate, shipBy ) && matches( typed, p.Order?.Customer, p.Product ) ),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [pieces, typed, shipBy.mode, shipBy.from, shipBy.to] )

  const plan = {...DEFAULT_PLAN, ...view.plan}
  const onLabel = productLabel => updateView( {productLabel} )

  // What the printout says it shows: the tab, plus any search, Ship By or
  // student filter
  const printFilters = [
    typed.length ? `matching "${view.search.trim()}"` : null,
    !matchesShipBy( null, shipBy ) ? shipByLabel( shipBy ) : null,
    tab === 'plan' && plan.sheet === 'CNC' && studentsOn( plan ) !== 'all' ? STUDENTS[studentsOn( plan )] : null,
  ].filter( Boolean ).join( ', ' )

  return (
    <Grid container spacing={6}>
      <Grid size={12}>
        <TabContext value={tab}>
          <div className='flex flex-col gap-6 print-area'>
            <div className='print-only'>
              <Typography variant='h5'>{tab === 'plan' ? `${plan.sheet} tracking sheet` : `Pipeline: ${TABS.find( t => t.value === tab ).label}`}</Typography>
              <Typography variant='body2'>
                {new Date().toLocaleDateString()}{printFilters ? ` · ${printFilters}` : ''}
              </Typography>
            </div>
            <div className='flex flex-wrap items-center justify-between gap-4 print-hide'>
              <CustomTabList onChange={(e, value) => updateView( {tab: value} )} variant='scrollable' pill='true'>
                {TABS.map( t => <Tab key={t.value} value={t.value} label={t.label} icon={<i className={t.icon} />} iconPosition='start' /> )}
              </CustomTabList>
              <div className='flex flex-wrap items-center gap-4 max-sm:is-full'>
                <SearchField
                  value={view.search ?? ''}
                  onChange={value => updateView( {search: value} )}
                  placeholder='Customer, company, product, SKU'
                  className='max-sm:is-full min-is-[340px]'
                />
                <ShipByFilter value={shipBy} onChange={value => updateView( {shipBy: value} )} />
                <Button variant='outlined' color='secondary' startIcon={<i className='ri-printer-line' />} onClick={() => window.print()}>
                  Print
                </Button>
              </div>
            </div>
            <TabPanel value='orders' className='p-0'><OrdersPanel orders={shown} products={products} /></TabPanel>
            <TabPanel value='products' className='p-0'><ProductsPanel products={productRows} label={view.productLabel} onLabel={onLabel} /></TabPanel>
            <TabPanel value='phases' className='p-0'><PhasesPanel pieces={shownPieces} /></TabPanel>
            <TabPanel value='plan' className='p-0'>
              <PlanPanel
                pieces={shownPieces}
                plan={plan}
                onPlan={partial => updateView( {plan: {...plan, ...partial}} )}
                label={view.productLabel}
                onLabel={onLabel}
              />
            </TabPanel>
          </div>
        </TabContext>
      </Grid>
    </Grid>
  )
}
