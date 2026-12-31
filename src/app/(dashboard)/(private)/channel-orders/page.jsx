import { readArtfulHomeReport } from '@/db/actions/artfulHome'
import { readChannelOrders, readEtsyConnection } from '@/db/actions/channelOrder'
import ArtfulHomeReport from './ArtfulHomeReport'
import ChannelOrdersListTable from './ChannelOrdersListTable'

// `?etsy=` is set by /api/etsy/callback after connecting Etsy: "connected",
// or what went wrong.
export default async function ChannelOrdersPage( {searchParams} )
{
  const [orders, etsy, artfulHome, {etsy: etsyOutcome}] = await Promise.all( [readChannelOrders(), readEtsyConnection(), readArtfulHomeReport(), searchParams] )

  return (
    <>
      <ArtfulHomeReport report={artfulHome} />
      <ChannelOrdersListTable orderData={orders} etsy={etsy} etsyOutcome={etsyOutcome ?? null} />
    </>
  )
}
