'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'

export const QBO_LABELS = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}

// Links to a sale's QuickBooks documents (`qbo.docs`), what was billed
// first; `suffix` names the sale when an Order has several.
export function QboDocLinks( {qbo, suffix = ''} )
{
  return qbo.docs.map( doc => (
    <Button key={doc.id} component='a' href={doc.url} target='_blank' rel='noopener noreferrer' variant='outlined' startIcon={<i className='ri-book-2-line' />}>
      QuickBooks {QBO_LABELS[doc.type]} {doc.docNumber}{suffix}
    </Button>
  ) )
}

// Asks QuickBooks now, rather than waiting for the daily check, whether an
// estimate has been invoiced. `check` is the page's server action.
export function CheckQuickBooksButton( {check} )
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
        toast.info( 'Not invoiced in QuickBooks yet' )
    } )
  }

  return (
    <Button variant='outlined' color='secondary' disabled={isPending} onClick={run} startIcon={<i className='ri-refresh-line' />}>
      {isPending ? 'Checking...' : 'Check QuickBooks'}
    </Button>
  )
}
