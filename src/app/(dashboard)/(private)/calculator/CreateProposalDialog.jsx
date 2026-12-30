'use client'

import { useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'

import { createProposal } from '@/db/actions/proposal'
import { proposalConfig } from '@/utils/proposals'
import ProposalFields, { fieldsData } from '../proposals/ProposalFields'

// Turns the lightbox into a Proposal, then opens its page to share it from.
// The Proposal has a copy: the lightbox can go on changing.
export default function CreateProposalDialog( {gallery, onClose} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [value, setValue] = useState( () => ({title: '', customer: null, message: '', config: proposalConfig()}) )

  function create()
  {
    startTransition( async () => {
      const result = await createProposal( fieldsData( value ), gallery ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Proposal created - it\'s ready to share' )
      router.push( `/proposals/${result.id}` )
    } )
  }

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle>Create a proposal from {gallery.length} piece{gallery.length === 1 ? '' : 's'}</DialogTitle>
      <DialogContent className='!pbs-2'><ProposalFields value={value} onChange={setValue} /></DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={onClose}>Cancel</Button>
        <Button variant='contained' disabled={isPending || !value.title.trim()} onClick={create}>{isPending ? 'Creating...' : 'Create'}</Button>
      </DialogActions>
    </Dialog>
  )
}
