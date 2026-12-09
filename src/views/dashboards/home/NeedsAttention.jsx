'use client'

import Link from 'next/link'

import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Grid from '@mui/material/Grid2'
import Typography from '@mui/material/Typography'

import CustomAvatar from '@core/components/mui/Avatar'

// What's waiting on someone, each linking to where it's dealt with -
// `attention` from readNeedsAttention(), `overdue` from the pipeline's
// stats (orders past their ship-by date).
export default function NeedsAttention( {attention, overdue} )
{
  const items = [
    {count: attention.toReview, title: attention.toReview === 1 ? 'Order to review' : 'Orders to review', href: '/channel-orders', color: 'primary', icon: 'ri-inbox-archive-line'},
    {count: attention.unmatchedLines, title: attention.unmatchedLines === 1 ? 'Unmatched line' : 'Unmatched lines', href: '/channel-orders/unmatched', color: 'warning', icon: 'ri-links-line'},
    {count: overdue, title: 'Past ship-by date', href: '/pipeline', color: 'error', icon: 'ri-alarm-warning-line'},
    {count: attention.failedEmails, title: attention.failedEmails === 1 ? 'Email not parsed' : 'Emails not parsed', href: '/channel-emails', color: 'secondary', icon: 'ri-mail-close-line'},
  ]

  const total = items.reduce( (n, i) => n + i.count, 0 )

  return (
    <Card>
      <CardHeader
        title='Needs attention'
        subheader={total
          ? <span className='text-textSecondary'>{total} {total === 1 ? 'thing' : 'things'} waiting on someone</span>
          : <span className='font-medium text-textPrimary'>All caught up</span>}
      />
      <CardContent>
        <Grid container spacing={4}>
          {items.map( item => (
            <Grid size={{xs: 6, sm: 3}} key={item.href}>
              <Link href={item.href} className='flex items-center gap-3'>
                <CustomAvatar variant='rounded' color={item.count ? item.color : 'secondary'} skin={item.count ? 'filled' : 'light'} className='shadow-xs'>
                  <i className={item.icon} />
                </CustomAvatar>
                <div>
                  <Typography variant='h5'>{item.count}</Typography>
                  <Typography variant='body2'>{item.title}</Typography>
                </div>
              </Link>
            </Grid>
          ) )}
        </Grid>
      </CardContent>
    </Card>
  )
}
