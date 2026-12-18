import Link from 'next/link'

import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import CardContent from '@mui/material/CardContent'
import Typography from '@mui/material/Typography'

import { NameLines } from '@/components/CustomerName'
import { readProductOptions, readUnmatchedLines } from '@/db/actions/channelOrder'
import tableStyles from '@core/styles/table.module.css'
import { buyerNames, money } from '../channelOrderFormat'
import ChannelOrderRef from '../ChannelOrderRef'
import LineProductPicker from '../LineProductPicker'

// Every unmatched line on a Channel Order still under review - or, with
// ?orders=accepted, also on accepted ones (history, e.g. recast QuickBooks
// sales) - across orders, ordered by channel SKU so repeats sit together:
// matching one with "remember" matches the rest with that SKU (see
// LineProductPicker).
export default async function UnmatchedLinesPage( {searchParams} )
{
  const accepted = ( await searchParams ).orders === 'accepted'
  const [lines, products] = await Promise.all( [readUnmatchedLines( {accepted} ), readProductOptions()] )
  const count = `${lines.length} line${lines.length === 1 ? '' : 's'}`

  return (
    <Card>
      <CardHeader
        title='Unmatched lines'
        subheader={accepted ? `${count} on new and accepted channel orders with no product yet` : `${count} on new channel orders with no product yet`}
        action={(
          <div className='flex flex-wrap items-center gap-4'>
            {accepted
              ? <Link href='/channel-orders/unmatched'>New orders only</Link>
              : <Link href='/channel-orders/unmatched?orders=accepted'>Include accepted orders</Link>}
            <Link href='/channel-orders'>All channel orders</Link>
          </div>
        )}
      />
      {lines.length ? (

        // Fixed layout so the table fits the card: long SKUs, descriptions
        // and names wrap rather than pushing the Product column off-screen
        <table className={tableStyles.table} style={{tableLayout: 'fixed', whiteSpace: 'normal', overflowWrap: 'anywhere'}}>
          <colgroup>
            <col style={{inlineSize: '15%'}} />
            <col />
            <col style={{inlineSize: '18%'}} />
            <col style={{inlineSize: '4.5rem'}} />
            <col style={{inlineSize: '7rem'}} />
            <col style={{inlineSize: '30%'}} />
          </colgroup>
          <thead>
            <tr><th>Channel SKU</th><th>Description</th><th>Order</th><th>Qty</th><th>Unit price</th><th>Product</th></tr>
          </thead>
            <tbody>
              {lines.map( line => (
                <tr key={line.id}>
                  <td>{line.sku || '—'}</td>
                  <td>{line.description || '—'}</td>
                  <td>
                    <ChannelOrderRef order={line.ChannelOrder} href={`/channel-orders/${line.ChannelOrder.id}`} />
                    <NameLines {...buyerNames( line.ChannelOrder )} dense />
                    {line.ChannelOrder.status === 'accepted' && <Typography variant='caption' color='text.secondary'>accepted</Typography>}
                  </td>
                  <td>{line.quantity ?? '—'}</td>
                  <td>{money( line.unitPrice )}</td>
                  <td><LineProductPicker line={line} products={products} editable fill /></td>
                </tr>
              ) )}
            </tbody>
          </table>
      ) : (
        <CardContent><Typography color='text.secondary'>{accepted ? 'Every line on a new or accepted channel order has a product.' : 'Every line on a new channel order has a product.'}</Typography></CardContent>
      )}
    </Card>
  )
}
