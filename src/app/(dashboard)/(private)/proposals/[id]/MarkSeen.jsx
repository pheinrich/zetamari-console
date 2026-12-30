'use client'

import { useEffect } from 'react'

import { useRouter } from 'next/navigation'

import { markProposalSeen } from '@/db/actions/proposal'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'

// Records that the console has shown a Proposal's events up to `eventId`,
// so its views stop counting in the menu's bubble. Done from the browser,
// so that only a page someone really opened counts.
export default function MarkSeen( {id, eventId} )
{
  const router = useRouter()

  useEffect( () => {
    if( !eventId )
      return

    markProposalSeen( id, eventId ).then( ({changed}) => {
      if( !changed )
        return

      announceNavCountsChanged()
      router.refresh()   // or Back could show the list with its old "new" chip
    }, () => {} )
  }, [id, eventId, router] )

  return null
}
