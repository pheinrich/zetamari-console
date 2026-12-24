'use server'

import { unauthorized } from 'next/navigation'

import { auth } from '@/libs/auth'
import { qboConnection } from '@/libs/quickbooks'

// The QuickBooks connection, for Settings' "Connect QuickBooks" card.
// Sales documents are made from accepted Channel Orders - see
// libs/quickbooksSales.js and db/actions/channelOrder.js.
export async function readQboConnection()
{
  if( !await auth() )
    unauthorized()

  return qboConnection()
}
