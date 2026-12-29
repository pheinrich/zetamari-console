'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'

import { unlinkQboDoc } from '@/db/actions/quickbooks'
import { useConfirm } from '@/contexts/confirmContext'

export const QBO_LABELS = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}

// Links to a sale's QuickBooks documents (`qbo.docs`), what was billed
// first; `suffix` names the sale when an Order has several. Each can be
// unlinked once it's been deleted or voided in QuickBooks (which is
// checked), so another can be started.
export function QboDocLinks( {qbo, suffix = ''} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()

  async function unlink( doc )
  {
    const name = `${QBO_LABELS[doc.type]} ${doc.docNumber}`

    if( !await confirm( `Unlink QuickBooks ${name}? This only works once it's been deleted or voided in QuickBooks${doc.type === 'Invoice' ? ', along with any payment the console recorded' : ''}.`, {confirmText: 'Unlink'} ) )
      return

    startTransition( async () => {
      const result = await unlinkQboDoc( doc.id ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( `Unlinked QuickBooks ${name}` )
      router.refresh()
    } )
  }

  return qbo.docs.map( doc => (
    <div key={doc.id} className='flex items-center'>
      <Button component='a' href={doc.url} target='_blank' rel='noopener noreferrer' variant='outlined' startIcon={<i className='ri-book-2-line' />}>
        QuickBooks {QBO_LABELS[doc.type]} {doc.docNumber}{suffix}
      </Button>
      <Tooltip title='Unlink, if deleted in QuickBooks'>
        <span>
          <IconButton size='small' disabled={isPending} onClick={() => unlink( doc )} aria-label={`Unlink QuickBooks ${QBO_LABELS[doc.type]} ${doc.docNumber}`}>
            <i className='ri-link-unlink-m' />
          </IconButton>
        </span>
      </Tooltip>
    </div>
  ) )
}

// Asks QuickBooks now, rather than waiting for the daily check, whether an
// estimate (or a class seat) has been invoiced. `check` is the page's server
// action, `none` what to say when it finds nothing.
export function CheckQuickBooksButton( {check, none = 'Not invoiced in QuickBooks yet'} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function run()
  {
    startTransition( async () => {
      const result = await check().catch( error => ({error: error.message}) )

      if( result.error )
        toast.error( result.error )
      else if( result.found.length )
      {
        toast.success( `Found QuickBooks Invoice ${result.found.map( f => f.docNumber ).join( ', ' )}` )
        router.refresh()
      }
      else
        toast.info( none )
    } )
  }

  return (
    <Button variant='outlined' color='secondary' disabled={isPending} onClick={run} startIcon={<i className='ri-refresh-line' />}>
      {isPending ? 'Checking...' : 'Check QuickBooks'}
    </Button>
  )
}
