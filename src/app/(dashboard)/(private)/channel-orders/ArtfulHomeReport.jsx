'use client'

import { useRef, useState } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'

import { acknowledgeArtfulHomeDates } from '@/db/actions/artfulHome'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import tableStyles from '@core/styles/table.module.css'
import { shipDateText } from './channelOrderFormat'

// A date that changes again is news again
const keyOf = r => `${r.orderId} ${r.promisedDate}`

// What the last checks of Artful Home found for someone to see
// (libs/channelOrders/artfulhomeSync.js), if anything. The menu's Parsed
// bubble counts these rows.
export default function ArtfulHomeReport( {report: {dates: allDates, shipped, canceled, missing}} )
{
  const router = useRouter()
  const [seen, setSeen] = useState( [] )
  const waiting = useRef( [] )
  const saving = useRef( false )
  const dates = allDates.filter( r => !seen.includes( keyOf( r ) ) )

  if( !dates.length && !shipped.length && !canceled.length && !missing.length )
    return null

  // The row goes at once, so many can be cleared in a row. Those clicked
  // while others are being saved are saved together next, and the page and
  // the menu catch up when none are left.
  async function acknowledge( clicked )
  {
    setSeen( keys => [...keys, keyOf( clicked )] )
    waiting.current.push( clicked )

    if( saving.current )
      return

    saving.current = true

    while( waiting.current.length )
    {
      const batch = waiting.current.splice( 0 )

      try
      {
        await acknowledgeArtfulHomeDates( batch.map( r => r.orderId ) )
      }
      catch
      {
        const failed = batch.map( keyOf )

        setSeen( keys => keys.filter( k => !failed.includes( k ) ) )
        toast.error( `Couldn't clear ${batch.map( r => r.ref ).join( ', ' )}. Please try again.` )
      }
    }

    saving.current = false
    announceNavCountsChanged()
    router.refresh()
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
              <Button size='small' onClick={() => acknowledge( r )}>Got it</Button>
            ) )}
            {shipped.map( r => row( r, `Shipped ${shipDateText( r.shippedOn )} there, but not handed off here` ) )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
