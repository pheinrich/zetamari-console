'use client'

import { useState, useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'

import { useConfirm } from '@/contexts/confirmContext'
import { deleteProposal, setProposalLink } from '@/db/actions/proposal'
import { proposalPath } from '@/utils/proposals'
import ShareDialog from './ShareDialog'

export default function ProposalActions( {proposal} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const [sharing, setSharing] = useState( false )
  const on = proposal.linkEnabled

  async function toggleLink()
  {
    if( on && !await confirm( 'Turn the link off? Anyone who has it will see that the proposal is no longer available, until you turn it on again.', {confirmText: 'Turn Off'} ) )
      return

    startTransition( async () => {
      const result = await setProposalLink( proposal.id, !on ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( on ? 'Link turned off' : 'Link turned on' )
      router.refresh()
    } )
  }

  async function remove()
  {
    if( !await confirm( `Delete "${proposal.title}"? Its link stops working, and its record of shares and views is deleted too. This can't be undone.`, {confirmText: 'Delete', destructive: true} ) )
      return

    startTransition( async () => {
      const result = await deleteProposal( proposal.id ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Proposal deleted' )
      router.push( '/proposals' )
    } )
  }

  return (
    <div className='flex flex-wrap gap-4'>
      <Button variant='contained' disabled={!on} onClick={() => setSharing( true )} startIcon={<i className='ri-share-line' />}>Share</Button>
      {on && <Button variant='outlined' component='a' href={proposalPath( proposal.token )} target='_blank' rel='noopener noreferrer' startIcon={<i className='ri-external-link-line' />}>View as client</Button>}
      <Button variant='outlined' component={Link} href={`/calculator?proposal=${proposal.id}`} startIcon={<i className='ri-ruler-2-line' />}>Edit pieces</Button>
      <Button variant='outlined' color='secondary' disabled={isPending} onClick={toggleLink}>{on ? 'Turn link off' : 'Turn link on'}</Button>
      <Button variant='outlined' color='error' disabled={isPending} onClick={remove}>Delete</Button>
      {sharing && <ShareDialog proposal={proposal} onClose={() => setSharing( false )} />}
    </div>
  )
}
