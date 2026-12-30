'use client'

import { useState } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import { recordProposalShare } from '@/db/actions/proposal'
import { proposalPath } from '@/utils/proposals'

// A link's tag: 8 random letters and digits
const newRef = () => Array.from( crypto.getRandomValues( new Uint8Array( 8 ) ), n => (n % 36).toString( 36 ) ).join( '' )

// Shares a Proposal: copies its link, or starts an email with it in the
// user's own mail app. Every share has a link of its own, so its views can
// be told from another's.
export default function ShareDialog( {proposal, onClose} )
{
  const router = useRouter()
  const [recipient, setRecipient] = useState( proposal.customer?.email ?? proposal.customer?.label ?? '' )

  function record( ref, method )
  {
    recordProposalShare( proposal.id, {ref, method, recipient} )
      .catch( error => ({error: error.message}) )
      .then( result => {
        if( result.error )
          return toast.error( `The share wasn't recorded: ${result.error}` )

        router.refresh()
        onClose()
      } )
  }

  const linkFor = ref => `${window.location.origin}${proposalPath( proposal.token, ref )}`

  // Copied before it's recorded: browsers only allow it straight from a click
  async function copy()
  {
    const ref = newRef()

    try
    {
      await navigator.clipboard.writeText( linkFor( ref ) )
    }
    catch
    {
      return toast.error( 'The browser wouldn\'t copy the link' )
    }

    toast.success( 'Link copied' )
    record( ref, 'copy' )
  }

  function email()
  {
    const ref = newRef()
    const to = /^\S+@\S+$/.test( recipient.trim() ) ? encodeURIComponent( recipient.trim() ) : ''

    window.location.href = `mailto:${to}?subject=${encodeURIComponent( proposal.title )}&body=${encodeURIComponent( `Here's your proposal from Zetamari:\n\n${linkFor( ref )}\n` )}`
    record( ref, 'email' )
  }

  return (
    <Dialog open onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle>Share &ldquo;{proposal.title}&rdquo;</DialogTitle>
      <DialogContent className='flex flex-col gap-4'>
        <Typography>Anyone with the link can see the proposal, without signing in.</Typography>
        <TextField fullWidth label='Who is it for?' value={recipient} onChange={e => setRecipient( e.target.value )} helperText='A name or email, so you can tell whose link was opened' />
      </DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={onClose}>Cancel</Button>
        <Button variant='outlined' onClick={email} startIcon={<i className='ri-mail-line' />}>Email</Button>
        <Button variant='contained' onClick={copy} startIcon={<i className='ri-file-copy-line' />}>Copy link</Button>
      </DialogActions>
    </Dialog>
  )
}
