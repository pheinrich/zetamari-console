'use client'

import { useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'

import { deleteOrder, startOrderQboDoc } from '@/db/actions/order'
import { useConfirm } from '@/contexts/confirmContext'
import { channelLabel } from '../../channel-orders/channelOrderFormat'
import { announceQbo } from '../../channel-orders/[id]/AcceptDialog'

const QBO_LABELS = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}

export default function OrderDetailActions( {order} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const confirm = useConfirm()

  async function handleDelete()
  {
    if( !await confirm( `Delete order #${order.id}? This removes its Pieces and cannot be undone.`, {confirmText: 'Delete', destructive: true} ) )
      return

    startTransition( async () => {
      try
      {
        await deleteOrder( order.id )
        toast.success( 'Order deleted' )
        router.push( '/orders' )
      }
      catch( err )
      {
        toast.error( 'Failed to delete the order' )
      }
    })
  }

  // One of its sales' QuickBooks documents (`channelOrderId`), or, for an
  // Order entered by hand, its direct sale's Invoice
  function startQboDoc( channelOrderId = null )
  {
    startTransition( async () => {
      // A request that dies (a timeout) throws rather than returning an error
      const result = await startOrderQboDoc( order.id, channelOrderId ).catch( error => ({error: `${error.message} - check QuickBooks before trying again`}) )

      announceQbo( result )
      router.refresh()
    } )
  }

  // Several sales (combined Orders) name their channels
  const several = order.ChannelOrders.length > 1
  const of = c => several ? ` (${channelLabel( c.channel )} #${c.externalOrderId})` : ''

  return (
    <div className='flex flex-wrap gap-4'>
      {order.ChannelOrders.map( c => c.qbo.url ? (
        <Button key={c.id} component='a' href={c.qbo.url} target='_blank' rel='noopener noreferrer' variant='outlined' startIcon={<i className='ri-book-2-line' />}>
          QuickBooks {QBO_LABELS[c.qboDocType]} {c.qboDocNumber}{of( c )}
        </Button>
      ) : c.qbo.becomes && (
        <Button key={c.id} variant='outlined' disabled={isPending} onClick={() => startQboDoc( c.id )} startIcon={<i className='ri-book-2-line' />}>
          Start QuickBooks {QBO_LABELS[c.qbo.becomes]}{of( c )}
        </Button>
      ) )}
      {order.qbo?.becomes && (
        <Button variant='outlined' disabled={isPending} onClick={() => startQboDoc()} startIcon={<i className='ri-book-2-line' />}>
          Start QuickBooks {QBO_LABELS[order.qbo.becomes]}
        </Button>
      )}
      <Button variant='outlined' color='secondary' component={Link} href={`/orders/${order.id}/edit`}>
        Edit
      </Button>
      <Button variant='outlined' color='error' disabled={isPending} onClick={handleDelete}>
        {isPending ? 'Deleting...' : 'Delete'}
      </Button>
    </div>
  )
}
