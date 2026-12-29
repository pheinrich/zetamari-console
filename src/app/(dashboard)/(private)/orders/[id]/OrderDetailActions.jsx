'use client'

import { useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'

import { checkOrderQbo, deleteOrder, startOrderQboDoc } from '@/db/actions/order'
import { useConfirm } from '@/contexts/confirmContext'
import { channelLabel } from '../../channel-orders/channelOrderFormat'
import { announceQbo } from '../../channel-orders/[id]/AcceptDialog'
import { CheckQuickBooksButton, QBO_LABELS, QboDocLinks } from '../../channel-orders/[id]/QboDocButtons'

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
      {order.ChannelOrders.map( c => c.qbo.docs.length ? (
        <QboDocLinks key={c.id} qbo={c.qbo} suffix={of( c )} />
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
      {order.ChannelOrders.some( c => c.qbo.canCheck ) && <CheckQuickBooksButton check={() => checkOrderQbo( order.id )} />}
      {order.classInvoices.map( i => (
        <Button key={i.url} component='a' href={i.url} target='_blank' rel='noopener noreferrer' variant='outlined' startIcon={<i className='ri-book-2-line' />}>
          QuickBooks Invoice {i.label}
        </Button>
      ) )}
      {order.liveClasses.map( c => (
        <Button key={`class${c.id}`} variant='outlined' component={Link} href={`/live-classes/${c.id}`} startIcon={<i className='ri-graduation-cap-line' />}>
          {c.name}
        </Button>
      ) )}
      <Button variant='outlined' color='secondary' component={Link} href={`/orders/${order.id}/edit`}>
        Edit
      </Button>
      <Button variant='outlined' color='error' disabled={isPending} onClick={handleDelete}>
        {isPending ? 'Deleting...' : 'Delete'}
      </Button>
    </div>
  )
}
