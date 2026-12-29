'use server'

import { unauthorized } from 'next/navigation'

import { auth } from '@/libs/auth'
import { qboConnection } from '@/libs/quickbooks'
import * as quickbooksDocs from '@/libs/quickbooksDocs'

// The QuickBooks connection, for Settings' "Connect QuickBooks" card.
// Sales documents are made from accepted Channel Orders - see
// libs/quickbooksSales.js and db/actions/channelOrder.js.
export async function readQboConnection()
{
  if( !await auth() )
    unauthorized()

  return qboConnection()
}

// Unlinks a sale's QuickBooks document that was deleted or voided there ->
// {success, type, docNumber} or {error}.
export async function unlinkQboDoc( id )
{
  if( !await auth() )
    unauthorized()

  try
  {
    return {success: true, ...await quickbooksDocs.unlinkQboDoc( id )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}
