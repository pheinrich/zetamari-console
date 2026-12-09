'use client'

import { useMemo } from 'react'

import Grid from '@mui/material/Grid2'

import PipelineStats from '@/app/(dashboard)/(private)/pipeline/PipelineStats'
import { summarizePipeline } from '@/app/(dashboard)/(private)/pipeline/summarizePipeline'
import NeedsAttention from './NeedsAttention'
import SalesByMonth from './SalesByMonth'
import TopCustomers from './TopCustomers'

// The home dashboard's cards. Pipeline stats are summed here, in the
// browser, since "overdue" depends on today's date where the person is.
export default function HomeDashboard( {orders, pieces, attention, sales, customers} )
{
  const stats = useMemo( () => summarizePipeline( {orders, pieces} ), [orders, pieces] )

  return (
    <Grid container spacing={6}>
      <Grid size={{xs: 12, md: 4, lg: 3}}>
        <PipelineStats stats={stats} filtered={false} />
      </Grid>
      <Grid size={{xs: 12, md: 8, lg: 9}}>
        <Grid container spacing={6}>
          <Grid size={12}>
            <NeedsAttention attention={attention} overdue={stats.overdue} />
          </Grid>
          <Grid size={{xs: 12, lg: 8}}>
            <SalesByMonth sales={sales} />
          </Grid>
          <Grid size={{xs: 12, lg: 4}}>
            <TopCustomers customers={customers} />
          </Grid>
        </Grid>
      </Grid>
    </Grid>
  )
}
