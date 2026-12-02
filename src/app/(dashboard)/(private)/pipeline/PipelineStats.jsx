'use client'

import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Divider from '@mui/material/Divider'
import Typography from '@mui/material/Typography'

import CustomAvatar from '@core/components/mui/Avatar'

const amount = n => Number( n.toFixed( 3 ) ).toLocaleString()

function Stat( {icon, color, value, label, detail} )
{
  return (
    <div className='flex items-center gap-4'>
      <CustomAvatar skin='light' color={color} variant='rounded' size={40}>
        <i className={`${icon} text-[22px]`} />
      </CustomAvatar>
      <div className='flex flex-col'>
        <Typography variant='h5'>{value}</Typography>
        <Typography variant='body2'>{label}{detail && <Typography component='span' variant='body2' color='text.secondary'> · {detail}</Typography>}</Typography>
      </div>
    </div>
  )
}

// Left-hand pane of the Pipeline page: what's still to ship, by the
// page's search and Ship By filter - `stats` from Pipeline.jsx's
// pipelineStats(); `filtered` when either narrows it.
export default function PipelineStats( {stats, filtered} )
{
  return (
    <Card>
      <CardHeader
        title='Pipeline'
        subheader={filtered ? `Matching the filters - ${stats.orderCount} of ${stats.allOrderCount} orders` : 'Everything ordered and not yet shipped'}
      />
      <CardContent className='flex flex-col gap-5'>
        <Stat icon='ri-shopping-cart-2-line' color='primary' value={stats.orderCount} label={stats.orderCount === 1 ? 'Order' : 'Orders'} detail={stats.partlyShipped ? `${stats.partlyShipped} partly shipped` : null} />
        <Stat icon='ri-stack-line' color='info' value={amount( stats.itemCount )} label='Items to ship' />
        <Stat icon='ri-price-tag-3-line' color='secondary' value={stats.productCount} label={stats.productCount === 1 ? 'Unique product' : 'Unique products'} />
        <Divider />
        <Stat icon='ri-hammer-line' color='warning' value={stats.inProduction} label='Pieces in production' />
        <Stat icon='ri-checkbox-circle-line' color='success' value={stats.ready} label='Pieces ready' />
        <Divider />
        <Stat icon='ri-alarm-warning-line' color='error' value={stats.overdue} label='Past their ship-by date' />
        <Stat icon='ri-calendar-event-line' color='primary' value={stats.dueThisWeek} label='Due in the next 7 days' />
        <Stat icon='ri-calendar-check-line' color='secondary' value={stats.nextShipBy ?? '—'} label='Next ship-by date' />
      </CardContent>
    </Card>
  )
}
