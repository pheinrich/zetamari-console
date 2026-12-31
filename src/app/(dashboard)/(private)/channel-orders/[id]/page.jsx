import Link from 'next/link'

import Grid from '@mui/material/Grid2'
import Alert from '@mui/material/Alert'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

import { NameLines } from '@/components/CustomerName'
import { readChannelOrder, readLiveClassOptions, readProductOptions } from '@/db/actions/channelOrder'
import tableStyles from '@core/styles/table.module.css'
import InboundEmailActions from '../../channel-emails/InboundEmailActions'
import {
  EMAIL_KIND_LABELS, buyerNames, channelLabel, dateTime, money, shipDateText,
} from '../channelOrderFormat'
import LineClassPicker from '../LineClassPicker'
import LineProductPicker from '../LineProductPicker'
import { channelOrderShipDate } from '@/utils/shipDate'
import ChannelOrderRef from '../ChannelOrderRef'
import ChannelOrderStatusChip from '../ChannelOrderStatus'
import { EmailStatusIcon } from '../../channel-emails/EmailStatus'
import ChannelOrderActions from './ChannelOrderActions'
import { addressLines } from '@/utils/shipments'

function Field( {label, children} )
{
  return <Typography><strong>{label}:</strong> {children || '—'}</Typography>
}

// One Channel Order as its channel reported it - see CONTEXT.md's
// Channel Order entry. Lines keep the channel's SKU/description/price;
// "Product" is the console Product the line matched (by SKU or Product
// Alias, or by hand), with a picker to match it while the order is new,
// and the channel's description beneath it. A class-seat line (a class
// bought on Squarespace) is matched to a Live Class instead, and any other
// line of a new Squarespace order can be, by hand.
// Its server actions run here too: starting a QuickBooks document makes
// several QuickBooks requests in a row.
export const maxDuration = 60

export default async function ChannelOrderPage( {params} )
{
  const {id} = await params
  const [order, products] = await Promise.all( [readChannelOrder( id ), readProductOptions()] )
  const canPickClass = order.channel === 'squarespace' && order.status === 'new'
  const classes = canPickClass || order.Lines.some( l => l.classSeat ) ? await readLiveClassOptions( order.Lines.map( l => l.liveClassId ) ) : []
  const shipTo = addressLines( order.shipTo )
  const billTo = addressLines( order.billTo )
  const shipBy = channelOrderShipDate( order )
  const emailErrors = [...new Set( order.emails.map( e => e.error ).filter( Boolean ) )]
  const lineSum = order.Lines.reduce( (sum, l) => sum + Number( l.unitPrice ?? 0 ) * Number( l.quantity ?? 0 ), 0 )

  const amounts = [
    ['Item subtotal', order.subtotal],
    ['Shipping', order.shipping],
    ['Discount', order.discount === null ? null : -Number( order.discount )],
    ['Tax', order.tax],
    [order.commissionLabel || 'Commission', order.commission === null ? null : -Number( order.commission )],
    [order.channel === 'faire' ? 'Total (payout)' : 'Total', order.total],
  ].filter( ([, v]) => v !== null && v !== undefined )

  return (
    <Grid container spacing={6}>
      <Grid size={{ xs: 12 }}>
        <Card>
          <CardContent className='flex flex-wrap items-center justify-between gap-6'>
            <div className='flex flex-col gap-1'>
              <ChannelOrderRef order={order} variant='h4' />
              <NameLines {...buyerNames( order )} />
            </div>
            <div className='flex flex-wrap items-center gap-4'>
              <ChannelOrderStatusChip status={order.status} size='medium' />
              {!order.linesComplete && <Chip variant='tonal' color='warning' label='incomplete' />}
              <ChannelOrderActions order={order} />
            </div>
          </CardContent>
        </Card>
      </Grid>

      {emailErrors.map( error => (
        <Grid key={error} size={{ xs: 12 }}>
          <Alert severity='warning'>{error}</Alert>
        </Grid>
      ) )}

      <Grid size={{ xs: 12, md: 4 }}>
        <Card className='bs-full'>
          <CardHeader title='Order' />
          <CardContent className='flex flex-col gap-2'>
            <Field label='Ordered'>{order.orderedOn}</Field>
            <Field label='Ship by'>
              {shipDateText( shipBy.date )}
              {shipBy.date && (
                <Typography component='span' variant='body2' color='text.secondary'>
                  {shipBy.origin === 'requested' ? ` (requested "${order.requestedShipDate}")` : ` (default: 3 business days${order.requestedShipDate ? `; asked for "${order.requestedShipDate}"` : ''})`}
                </Typography>
              )}
            </Field>
            <Field label='Ship via'>{order.shippingMethod}</Field>
            {order.channelStatus && (
              <Field label={`At ${channelLabel( order.channel )}`}>
                {order.channelStatus}{order.channelShippedOn ? ` ${shipDateText( order.channelShippedOn )}` : order.channelShipDate ? `, due ${shipDateText( order.channelShipDate )}` : ''}
              </Field>
            )}
            <Field label='Payment'>{order.paymentType}</Field>
            <Field label='Received'>{dateTime( order.createdAt )}</Field>
            {/* Plum Bottom's notes are the gallery's whole hand-written message - keep its line breaks. */}
            {order.notes && (
              <Typography className='whitespace-pre-line'><strong>Notes:</strong> {order.notes}</Typography>
            )}
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 4 }}>
        <Card className='bs-full'>
          <CardHeader title='Buyer' />
          <CardContent className='flex flex-col gap-2'>
            <Field label='Company'>{order.buyerCompany}</Field>
            <Field label='Name'>{order.buyerName}</Field>
            <Field label='Email'>{order.buyerEmail}</Field>
            <Field label='Phone'>{order.buyerPhone}</Field>
            {order.buyerExternalId && <Field label={`${channelLabel( order.channel )} ID`}>{order.buyerExternalId}</Field>}
            <Typography className='mbs-2'><strong>Ship to:</strong></Typography>
            {shipTo.length
              ? shipTo.map( (line, i) => <Typography key={i}>{line}</Typography> )
              : <Typography color='text.secondary'>No shipping address</Typography>}
            {billTo.length > 0 && billTo.join( '\n' ) !== shipTo.join( '\n' ) && (
              <>
                <Typography className='mbs-2'><strong>Bill to:</strong></Typography>
                {billTo.map( (line, i) => <Typography key={i}>{line}</Typography> )}
              </>
            )}
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12, md: 4 }}>
        <Card className='bs-full'>
          <CardHeader title='Amounts' />
          <CardContent className='flex flex-col gap-2'>
            {amounts.length ? amounts.map( ([label, value]) => (
              <div key={label} className='flex justify-between gap-4'>
                <Typography>{label}</Typography>
                <Typography className='font-medium'>{money( value )}</Typography>
              </div>
            ) ) : <Typography color='text.secondary'>The channel didn&apos;t report amounts</Typography>}
          </CardContent>
        </Card>
      </Grid>

      <Grid size={{ xs: 12 }}>
        <Card>
          <CardHeader
            title='Lines'
            subheader={!order.linesComplete
              ? `Incomplete: ${order.Lines.length}${order.expectedLineCount ? ` of ${order.expectedLineCount}` : ''} lines, or details missing - fill in from the channel`
              : null}
          />
          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <thead>
                <tr><th>Channel SKU</th><th>Product</th><th>Qty</th><th>Unit price</th><th>Line total</th></tr>
              </thead>
              <tbody>
                {order.Lines.map( line => (
                  <tr key={line.id}>
                    <td>{line.sku || '—'}</td>
                    {/* The match above the channel's own description, which wraps rather than widening the row */}
                    <td className='min-is-[240px] max-is-[560px] whitespace-normal'>
                      {line.classSeat
                        ? <LineClassPicker line={line} classes={classes} editable={order.status === 'new'} />
                        : <LineProductPicker line={line} products={products} classes={canPickClass ? classes : []} editable={order.status !== 'dismissed'} />}
                      {line.description && (
                        <Typography variant='body2' color='text.secondary' className='break-words whitespace-pre-wrap mbs-1'>{line.description}</Typography>
                      )}
                    </td>
                    <td>{line.quantity ?? '—'}</td>
                    <td>{money( line.unitPrice )}</td>
                    <td>{line.unitPrice !== null && line.quantity !== null ? money( Number( line.unitPrice ) * line.quantity ) : '—'}</td>
                  </tr>
                ) )}
                <tr>
                  <td colSpan={4} className='text-end'><strong>Lines total</strong></td>
                  <td><strong>{money( lineSum )}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      </Grid>

      <Grid size={{ xs: 12 }}>
        <Card>
          <CardHeader title='Source emails' />
          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <thead>
                <tr><th>Received</th><th>Subject</th><th>Kind</th><th>Status</th><th></th></tr>
              </thead>
              <tbody>
                {order.emails.map( email => (
                  <tr key={email.id}>
                    <td>{dateTime( email.receivedAt )}</td>
                    <td><Link href={`/channel-emails/${email.id}`}>{email.subject || '(no subject)'}</Link></td>
                    <td>{EMAIL_KIND_LABELS[email.kind] ?? '—'}</td>
                    <td><EmailStatusIcon status={email.status} detail={email.error} /></td>
                    <td><InboundEmailActions email={email} size='small' afterUndoHref='/channel-orders' /></td>
                  </tr>
                ) )}
              </tbody>
            </table>
          </div>
        </Card>
      </Grid>
    </Grid>
  )
}
