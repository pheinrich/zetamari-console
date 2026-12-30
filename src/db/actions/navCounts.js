'use server'

import { unauthorized } from 'next/navigation'

import ChannelOrder from '@/db/models/ChannelOrder'
import InboundEmail from '@/db/models/InboundEmail'
import Shipment from '@/db/models/Shipment'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { countNewViews } from '@/libs/proposals'

// The menu's bubbles (hooks/useNavCounts.js):
//   receivedEmails     Inbound Emails still 'received' - arrived, not yet
//                      parsed, ignored or failed (Inbound)
//   newChannelOrders   Channel Orders still 'new' - awaiting accept or
//                      dismiss (Parsed)
//   openShipments      Shipments not yet handed off (Orders > Shipments)
//   viewedProposals    Proposals a client has viewed since their page was
//                      last opened in the console (Proposals)
export async function readNavCounts()
{
  if( !await auth() )
    unauthorized()

  await sequelize.sync()

  const [receivedEmails, newChannelOrders, openShipments, viewedProposals] = await Promise.all( [
    InboundEmail.count( {where: {status: 'received'}} ),
    ChannelOrder.count( {where: {status: 'new'}} ),
    Shipment.count( {where: {handedOffAt: null}} ),
    countNewViews( {distinct: true, col: 'proposalId'} ),
  ] )

  return {receivedEmails, newChannelOrders, openShipments, viewedProposals}
}
