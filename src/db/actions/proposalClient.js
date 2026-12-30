'use server'

import { headers } from 'next/headers'

import { auth } from '@/libs/auth'
import { changedPiece, proposalByToken, recordView } from '@/libs/proposals'

// What a Proposal's page calls for its client. These run signed out: the
// link's token is all that lets them in, and only to that Proposal (see
// libs/proposals.js for what may leave the server).

const GONE = 'This proposal is no longer available'

// -> {piece} or {error}
export async function changeProposalPiece( token, pieceId, change )
{
  const proposal = await proposalByToken( token )

  if( !proposal )
    return {error: GONE}

  try
  {
    return {piece: changedPiece( proposal, pieceId, change )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// Called by the page once it's open in a browser, so that the previews
// messaging apps make of a link don't count. Nor do the console's own users.
export async function recordProposalView( token, ref, visitor )
{
  if( await auth() )
    return

  const proposal = await proposalByToken( token )

  if( proposal )
    await recordView( proposal, {ref, visitor, userAgent: (await headers()).get( 'user-agent' )} )
}
