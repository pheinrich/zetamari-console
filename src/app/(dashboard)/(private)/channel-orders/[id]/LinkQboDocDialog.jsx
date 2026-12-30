'use client'

import { useState, useTransition } from 'react'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import { findQboDocs, linkQboDoc } from '@/db/actions/quickbooks'
import { money } from '../channelOrderFormat'
import { QBO_LABELS } from './QboDocButtons'

// Links a sale to a document made in QuickBooks itself: finds it there by
// its number and shows what it is, to be confirmed. `target` is as
// libs/quickbooksLinks.js takes it. onLinked() is called once it's linked.
export default function LinkQboDocDialog( {target, onClose, onLinked} )
{
  const [isPending, startTransition] = useTransition()
  const [number, setNumber] = useState( '' )
  const [docs, setDocs] = useState( null )
  const [error, setError] = useState( null )

  function find( e )
  {
    e.preventDefault()
    setError( null )

    startTransition( async () => {
      const result = await findQboDocs( target, number ).catch( error => ({error: error.message}) )

      setDocs( result.docs ?? null )
      setError( result.error ?? null )
    } )
  }

  function link( doc )
  {
    startTransition( async () => {
      const result = await linkQboDoc( target, doc.type, doc.qboId ).catch( error => ({error: error.message}) )

      if( result.error )
        return setError( result.error )

      const invoices = result.found.map( f => `Invoice ${f.docNumber}` )

      toast.success( `Linked QuickBooks ${[`${QBO_LABELS[doc.type]} ${result.docNumber}`, ...invoices].join( ' and ' )}` )
      onLinked()
    } )
  }

  return (
    <Dialog open onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle>Link an existing QuickBooks document</DialogTitle>
      <DialogContent className='flex flex-col gap-4'>
        <Typography>For an invoice, estimate or sales receipt that was made in QuickBooks. Nothing changes there.</Typography>
        <form onSubmit={find} className='flex items-center gap-4'>
          <TextField
            autoFocus
            fullWidth
            size='small'
            label='Number'
            value={number}
            onChange={e => {
              setNumber( e.target.value )
              setDocs( null )
              setError( null )
            }}
          />
          <Button type='submit' variant='outlined' disabled={isPending || !number.trim()}>{isPending && !docs ? 'Finding...' : 'Find'}</Button>
        </form>
        {error && <Alert severity='error'>{error}</Alert>}
        {docs?.map( doc => (
          <div key={`${doc.type}${doc.qboId}`} className='flex flex-col gap-3 border rounded p-4'>
            <div className='flex items-center justify-between gap-4'>
              <div>
                <Typography className='font-medium' color='text.primary'>
                  <a href={doc.url} target='_blank' rel='noopener noreferrer'>{QBO_LABELS[doc.type]} {doc.docNumber}</a>
                </Typography>
                <Typography>{doc.customer ?? 'No customer'}</Typography>
                <Typography variant='body2'>{[doc.date, money( doc.total )].filter( Boolean ).join( ' · ' )}</Typography>
              </div>
              <Button variant='contained' disabled={isPending} onClick={() => link( doc )}>Link</Button>
            </div>
            {doc.warnings.map( w => <Alert key={w} severity='warning'>{w}</Alert> )}
          </div>
        ) )}
      </DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  )
}
