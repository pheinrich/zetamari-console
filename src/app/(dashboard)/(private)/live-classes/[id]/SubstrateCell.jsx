'use client'

import { useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Typography from '@mui/material/Typography'

import { markSeatBilled } from '@/db/actions/liveClass'

const EDGE_LABELS = {silver: 'Silver', gold: 'Gold'}

// A class seat's substrate on the roster: what it is, its edge and colors,
// how far along it is (linked to the Order that makes it), its QuickBooks
// invoice when that's known, and a reminder while the invoice still has to be changed to match.
export default function SubstrateCell( {seat, view, disabled, onEdit} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const {product, billing, invoice} = view

  function markBilled()
  {
    startTransition( async () => {
      await markSeatBilled( seat.id )
      router.refresh()
    } )
  }

  return (
    <div className='flex items-start gap-1 min-is-[220px]'>
      <IconButton size='small' disabled={disabled} onClick={onEdit} title='Change the substrate, edge or colors'>
        <i className='ri-pencil-line' />
      </IconButton>
      <div className='flex flex-col gap-1'>
        <Typography color={product ? 'text.primary' : 'text.secondary'}>{product?.name ?? 'None'}</Typography>
        {(seat.substrateColor || seat.colorNotes) && (
          <Typography variant='body2' color='text.secondary'>{[EDGE_LABELS[seat.substrateColor], seat.colorNotes].filter( Boolean ).join( ' - ' )}</Typography>
        )}
        {view.orderId && (
          <Chip
            component={Link}
            href={`/orders/${view.orderId}`}
            clickable
            size='small'
            variant='tonal'
            className='is-fit'
            color={view.phase === 'Ready' ? 'success' : view.phase ? 'info' : 'warning'}
            label={`${view.fromStock ? 'From inventory' : view.phase ?? 'Not on its order'} - Order #${view.orderId}`}
          />
        )}
        {invoice && (
          <Typography component='a' variant='body2' color='primary.main' href={invoice.url} target='_blank' rel='noopener noreferrer'>Invoice {invoice.label}</Typography>
        )}
        {billing && (
          <div className='flex flex-col items-start'>
            <Typography variant='body2' color='warning.main'>
              Invoice needs updating:{' '}
              {billing.was ? `${billing.was} is now ` : 'add '}
              {product ? billing.sku ?? product.name : 'no substrate'}
            </Typography>
            <Button size='small' color='secondary' disabled={isPending} onClick={markBilled}>Mark updated</Button>
          </div>
        )}
      </div>
    </div>
  )
}
