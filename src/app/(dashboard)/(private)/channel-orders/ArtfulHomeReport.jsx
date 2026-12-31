'use client'

import { useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'

import { acknowledgeArtfulHomeDate } from '@/db/actions/artfulHome'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import tableStyles from '@core/styles/table.module.css'
import { shipDateText } from './channelOrderFormat'

// What the last checks of Artful Home found for someone to see
// (libs/channelOrders/artfulhomeSync.js), if anything. The menu's Parsed
// bubble counts these rows.
export default function ArtfulHomeReport( {report: {dates, shipped, canceled, missing}} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  if( !dates.length && !shipped.length && !canceled.length && !missing.length )
    return null

  function acknowledge( orderId )
  {
    startTransition( async () => {
      await acknowledgeArtfulHomeDate( orderId ).catch( error => toast.error( error.message ) )

      announceNavCountsChanged()
      router.refresh()
    } )
  }

  const row = (r, text, action = null) => (
    <tr key={r.ref + (r.orderId ?? '')}>
      <td>{r.channelOrderId ? <Link href={`/channel-orders/${r.channelOrderId}`}>{r.ref}</Link> : r.ref}</td>
      <td>{r.orderId ? <Link href={`/orders/${r.orderId}`}>Order #{r.orderId}</Link> : '—'}</td>
      <td className='is-full whitespace-normal'>{text}</td>
      <td>{action}</td>
    </tr>
  )

  return (
    <Card className='mbe-6'>
      <CardHeader title='Artful Home: needs a look' subheader='Found in Artist Center' />
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <tbody>
            {missing.map( r => row( r, `Ordered ${shipDateText( r.orderedOn )} (${r.status} there), but no email for it has come in` ) )}
            {canceled.map( r => row( r, 'Canceled there, but still an order here' ) )}
            {dates.map( r => row(
              r,
              `Promised date changed from ${shipDateText( r.promisedDateWas )} to ${shipDateText( r.promisedDate )}, to match theirs`,
              <Button size='small' disabled={isPending} onClick={() => acknowledge( r.orderId )}>Got it</Button>
            ) )}
            {shipped.map( r => row( r, `Shipped ${shipDateText( r.shippedOn )} there, but not handed off here` ) )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
