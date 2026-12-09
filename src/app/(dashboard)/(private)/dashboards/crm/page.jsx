import { readNeedsAttention, readSalesByMonth, readTopCustomers } from '@/db/actions/dashboard'
import { readPipelineOrders } from '@/db/actions/order'
import { readPiecesForProduction } from '@/db/actions/piece'
import HomeDashboard from '@views/dashboards/home/HomeDashboard'

// The home page (themeConfig.homePageUrl): what's in the pipeline, what's
// waiting on someone, and how sales are going.
export default async function DashboardHome()
{
  const [{orders}, pieces, attention, sales, customers] = await Promise.all( [
    readPipelineOrders(), readPiecesForProduction(), readNeedsAttention(), readSalesByMonth(), readTopCustomers(),
  ] )

  return (
    <HomeDashboard
      orders={orders}
      pieces={pieces}
      attention={attention}
      sales={sales}
      customers={customers}
    />
  )
}
