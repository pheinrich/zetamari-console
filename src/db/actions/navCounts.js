'use server'

import { unauthorized } from 'next/navigation'

import ChannelOrder from '@/db/models/ChannelOrder'
import InboundEmail from '@/db/models/InboundEmail'
import Shipment from '@/db/models/Shipment'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { artfulHomeReport } from '@/libs/channelOrders/artfulhomeSync'
import { countNewViews } from '@/libs/proposals'

// The menu's bubbles (hooks/useNavCounts.js):
//   receivedEmails     Inbound Emails still 'received' - arrived, not yet
//                      parsed, ignored or failed (Inbound)
//   newChannelOrders   Channel Orders still 'new' - awaiting accept or
//                      dismiss (Parsed)
//   artfulHomeNotices  what the Artful Home sync found for a person to see:
//                      changed dates, and shipped, canceled and missing
//                      orders (Parsed, with newChannelOrders)
//   openShipments      Shipments not yet handed off (Orders > Shipments)
//   viewedProposals    Proposals a client has viewed since their page was
//                      last opened in the console (Proposals)
export async function readNavCounts()
{
  if( !await auth() )
    unauthorized()

  await sequelize.sync()

  const [receivedEmails, newChannelOrders, openShipments, viewedProposals, artfulHome] = await Promise.all( [
    InboundEmail.count( {where: {status: 'received'}} ),
    ChannelOrder.count( {where: {status: 'new'}} ),
    Shipment.count( {where: {handedOffAt: null}} ),
    countNewViews( {distinct: true, col: 'proposalId'} ),
    artfulHomeReport(),
  ] )

  const artfulHomeNotices = Object.values( artfulHome ).reduce( (sum, list) => sum + list.length, 0 )

  return {receivedEmails, newChannelOrders, openShipments, viewedProposals, artfulHomeNotices}
}
