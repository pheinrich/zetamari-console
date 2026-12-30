'use server'

import { unauthorized } from 'next/navigation'

import { auth } from '@/libs/auth'
import { qboConnection } from '@/libs/quickbooks'
import * as quickbooksDocs from '@/libs/quickbooksDocs'
import { findDocs, linkDoc } from '@/libs/quickbooksLinks'

// The QuickBooks connection, for Settings' "Connect QuickBooks" card.
// Sales documents are made from accepted Channel Orders - see
// libs/quickbooksSales.js and db/actions/channelOrder.js.
export async function readQboConnection()
{
  if( !await auth() )
    unauthorized()

  return qboConnection()
}

// The QuickBooks documents with a number, to link to a sale (`target`: see
// libs/quickbooksLinks.js) -> {docs} or {error}.
export async function findQboDocs( target, docNumber )
{
  if( !await auth() )
    unauthorized()

  try
  {
    return {docs: await findDocs( target, docNumber )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// -> {success, type, docNumber, channelOrderId, found} or {error}
export async function linkQboDoc( target, type, qboId )
{
  if( !await auth() )
    unauthorized()

  try
  {
    return {success: true, ...await linkDoc( target, type, qboId )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Unlinks a sale's QuickBooks document: one linked by hand, or one that was
// deleted or voided there -> {success, type, docNumber, orderId} or {error};
// orderId is set when an Order's direct sale went with it.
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
