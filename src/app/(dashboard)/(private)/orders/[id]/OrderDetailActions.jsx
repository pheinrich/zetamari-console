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
import QuickBooksMenu from '../../channel-orders/[id]/QuickBooksMenu'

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

  // Its sales (several, for combined Orders); or, for an Order entered by
  // hand, the one that starting or linking a document would record; and its
  // class seats' invoices, which are linked from the class's page
  const sales = [
    ...order.ChannelOrders.map( c => ({
      key: `sale${c.id}`,
      name: `${channelLabel( c.channel )} #${c.externalOrderId}`,
      docs: c.qbo.docs,
      target: c.channel === 'quickbooks' ? null : {channelOrderId: c.id},
      start: c.qbo.becomes && {type: c.qbo.becomes, run: () => startQboDoc( c.id )},
    }) ),
    order.qbo?.becomes && {key: 'direct', docs: [], target: {orderId: order.id}, start: {type: order.qbo.becomes, run: () => startQboDoc()}},
    order.classInvoices.length > 0 && {key: 'class', name: 'Class', docs: order.classInvoices.map( i => ({id: i.url, type: 'Invoice', docNumber: i.label, url: i.url}) )},
  ].filter( Boolean )

  return (
    <div className='flex flex-wrap gap-4'>
      <QuickBooksMenu sales={sales} disabled={isPending} check={order.ChannelOrders.some( c => c.qbo.canCheck ) ? () => checkOrderQbo( order.id ) : null} />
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
