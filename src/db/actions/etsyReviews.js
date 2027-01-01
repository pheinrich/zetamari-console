'use server'

import { unauthorized } from 'next/navigation'

import { auth } from '@/libs/auth'
import * as reviews from '@/libs/channelOrders/etsyReviews'

// The check for new Etsy reviews (libs/channelOrders/etsyReviews.js), from
// its card in Settings.

async function requireSession()
{
  if( !await auth() )
    unauthorized()
}

export async function readEtsyReviews()
{
  await requireSession()

  return reviews.etsyReviewsState()
}

// -> {added, waiting}, {skipped} or {error}
export async function checkEtsyReviews()
{
  await requireSession()

  return reviews.syncEtsyReviews()
}

export async function dismissEtsyReview( transactionId )
{
  await requireSession()
  await reviews.dismissEtsyReview( String( transactionId ) )
}
