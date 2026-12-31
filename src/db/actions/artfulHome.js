'use server'

import { unauthorized } from 'next/navigation'

import { auth } from '@/libs/auth'
import * as sync from '@/libs/channelOrders/artfulhomeSync'

// The Artful Home sync (libs/channelOrders/artfulhomeSync.js): its switch in
// Settings, and what it found that needs a person, on the Parsed page.

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  return session
}

export async function readArtfulHomeSync()
{
  await requireSession()

  return sync.artfulHomeSyncState()
}

export async function readArtfulHomeReport()
{
  await requireSession()

  return sync.artfulHomeReport()
}

// -> {success} or {error}
export async function setArtfulHomeSync( enabled )
{
  const session = await requireSession()

  try
  {
    await sync.setArtfulHomeSync( Boolean( enabled ), Number( session.user.id ) )

    return {success: true}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// -> {checked}, {skipped} or {error}
export async function checkArtfulHome()
{
  await requireSession()

  return sync.syncArtfulHome()
}

// Someone has seen that these Orders' promised dates changed
export async function acknowledgeArtfulHomeDates( orderIds )
{
  await requireSession()
  await sync.acknowledgeArtfulHomeDates( orderIds.map( Number ) )
}
