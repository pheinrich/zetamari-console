'use client'

import dynamic from 'next/dynamic'

import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Typography from '@mui/material/Typography'
import { useTheme } from '@mui/material/styles'

import { dollars, percentChange, shortDollars } from './format'

const AppReactApexCharts = dynamic( () => import( '@/libs/styles/AppReactApexCharts' ) )

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// Sales per month, this year beside last - `sales` from readSalesByMonth().
// Months still to come this year are left empty rather than shown as zero.
export default function SalesByMonth( {sales} )
{
  const theme = useTheme()
  const monthNow = new Date().getMonth() + 1
  const change = percentChange( sales.yearToDate, sales.lastYearToDate )

  const series = [
    {name: String( sales.year - 1 ), data: sales.months.map( m => Math.round( m.lastYear ) )},
    {name: String( sales.year ), data: sales.months.map( m => m.month <= monthNow ? Math.round( m.thisYear ) : null )},
  ]

  const options = {
    chart: {parentHeightOffset: 0, toolbar: {show: false}},
    grid: {
      borderColor: 'var(--mui-palette-divider)',
      strokeDashArray: 6,
      padding: {left: 0, right: 0},
    },
    legend: {
      offsetY: 6,
      fontSize: '15px',
      markers: {radius: 15, height: 10, width: 10, offsetX: theme.direction === 'rtl' ? 7 : -4},
      itemMargin: {horizontal: 9},
      labels: {colors: 'var(--mui-palette-text-secondary)'},
    },
    dataLabels: {enabled: false},
    colors: ['var(--mui-palette-secondary-main)', 'var(--mui-palette-primary-main)'],
    plotOptions: {bar: {borderRadius: 4, columnWidth: '60%', borderRadiusApplication: 'end'}},
    states: {hover: {filter: {type: 'none'}}, active: {filter: {type: 'none'}}},
    tooltip: {y: {formatter: v => dollars( v )}},
    xaxis: {
      categories: MONTHS,
      axisTicks: {show: false},
      axisBorder: {show: false},
      labels: {style: {colors: 'var(--mui-palette-text-disabled)', fontSize: '13px'}},
    },
    yaxis: {
      tickAmount: 4,
      labels: {formatter: v => shortDollars( v ), style: {colors: 'var(--mui-palette-text-disabled)', fontSize: '13px'}},
    },
  }

  return (
    <Card>
      <CardHeader
        title='Sales by month'
        subheader='Accepted orders, from the QuickBooks history and channel emails'
      />
      <CardContent>
        <div className='flex items-baseline gap-x-3 gap-y-1 flex-wrap mbe-2'>
          <Typography variant='h4'>{dollars( sales.yearToDate )}</Typography>
          <Typography color='text.secondary'>{sales.year} to date</Typography>
          {change !== null && (
            <Typography color={change >= 0 ? 'success.main' : 'error.main'} className='flex items-center'>
              <i className={change >= 0 ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'} />
              {Math.abs( change )}% vs {dollars( sales.lastYearToDate )} this time last year
            </Typography>
          )}
        </div>
        <AppReactApexCharts type='bar' height={280} width='100%' series={series} options={options} />
      </CardContent>
    </Card>
  )
}
