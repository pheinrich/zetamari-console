'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'

export const QBO_LABELS = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}

// Asks QuickBooks now, rather than waiting for the daily check, whether an
// estimate (or a class seat) has been invoiced -> [isPending, run]. `check`
// is the page's server action, `none` what to say when it finds nothing.
export function useCheckQuickBooks( check, none = 'Not invoiced in QuickBooks yet' )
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

  return [isPending, run]
}

export function CheckQuickBooksButton( {check, none} )
{
  const [isPending, run] = useCheckQuickBooks( check, none )

  return (
    <Button variant='outlined' color='secondary' disabled={isPending} onClick={run} startIcon={<i className='ri-refresh-line' />}>
      {isPending ? 'Checking...' : 'Check QuickBooks'}
    </Button>
  )
}
