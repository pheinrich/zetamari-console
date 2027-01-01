'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Typography from '@mui/material/Typography'

import { checkEtsyReviews, dismissEtsyReview } from '@/db/actions/etsyReviews'
import When from '../proposals/When'

const outcome = ({added, skipped}) =>
  skipped ? 'Etsy isn’t connected' : added ? `Added ${added} ${added === 1 ? 'review' : 'reviews'} to testimonials` : 'Nothing new to add'

// How the last check for Etsy reviews went, and those it couldn't place
// (libs/channelOrders/etsyReviews.js)
export default function EtsyReviews( {reviews: {configured, connected, checkedAt, error, waiting}} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  function run( action, message )
  {
    startTransition( async () => {
      const result = await action().catch( error => ({error: error.message}) )

      if( result?.error )
        toast.error( result.error )
      else
        toast.success( message( result ) )

      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader title='Etsy reviews' subheader='Adds new 5-star reviews to the testimonials of the customers who wrote them, once a day.' />
      <CardContent className='flex flex-col gap-4'>
        {error && <Alert severity='warning'>The last check failed: {error}</Alert>}
        {!configured || !connected ? (
          <Alert severity='warning'>{configured ? 'Etsy isn’t connected. Connect it on the Parsed page.' : 'ETSY_API_KEY and ETSY_SHARED_SECRET aren’t both set on this server.'}</Alert>
        ) : (
          <div className='flex flex-wrap items-center gap-4'>
            <Button variant='outlined' disabled={isPending} onClick={() => run( checkEtsyReviews, outcome )} startIcon={<i className='ri-refresh-line' />}>
              {isPending ? 'Checking…' : 'Check now'}
            </Button>
            <Typography variant='body2' color='text.secondary'>{checkedAt ? <>Last check: <When at={checkedAt} /></> : 'Not checked yet'}</Typography>
          </div>
        )}
        {waiting.length > 0 && (
          <div className='flex flex-col gap-3'>
            <Typography>These have no customer here yet. Each is added once its order is accepted, or dismiss it.</Typography>
            {waiting.map( r => (
              <div key={r.transactionId} className='flex items-start justify-between gap-4'>
                <div className='min-is-0 [overflow-wrap:anywhere]'>
                  <Typography color='text.primary'>{r.text}</Typography>
                  <Typography variant='body2' color='text.secondary'>
                    {[r.receiptId ? `Etsy order ${r.receiptId}` : 'Etsy no longer has the order', r.title].filter( Boolean ).join( ', ' )}, <When at={r.writtenAt} />
                  </Typography>
                </div>
                <Button size='small' color='secondary' disabled={isPending} onClick={() => run( () => dismissEtsyReview( r.transactionId ), () => 'Review dismissed' )}>Dismiss</Button>
              </div>
            ) )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
