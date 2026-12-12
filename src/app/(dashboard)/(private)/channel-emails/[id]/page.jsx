
import Grid from '@mui/material/Grid2'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Typography from '@mui/material/Typography'

import { readInboundEmail } from '@/db/actions/channelOrder'
import { EMAIL_KIND_LABELS, dateTime } from '../../channel-orders/channelOrderFormat'
import EmailSourceView from '../EmailSourceView'
import EmailStatusChip from '../EmailStatus'
import InboundEmailActions from '../InboundEmailActions'
import ChannelOrderRef from '../../channel-orders/ChannelOrderRef'
import { ChannelOrderStatusIcon } from '../../channel-orders/ChannelOrderStatus'
import { ChannelLabel } from '@/components/ChannelIcon'

function Field( {label, children} )
{
  return <Typography><strong>{label}:</strong> {children || '—'}</Typography>
}

export default async function InboundEmailPage( {params} )
{
  const {id} = await params
  const email = await readInboundEmail( id )

  return (
    <Grid container spacing={6}>
      <Grid size={{ xs: 12 }}>
        <Card>
          <CardContent className='flex flex-wrap items-start justify-between gap-6'>
            <div className='flex flex-col gap-2'>
              <Typography variant='h5'>{email.subject || '(no subject)'}</Typography>
              <Field label='From'>{email.fromAddress}</Field>
              <Field label='Sent'>{dateTime( email.sentAt )}</Field>
              <Field label='Received'>{dateTime( email.receivedAt )}</Field>
              <Field label='Source'>{email.channel ? <ChannelLabel channel={email.channel} /> : null}</Field>
              <Field label='Kind'>{EMAIL_KIND_LABELS[email.kind]}</Field>
              {email.ChannelOrder && (
                <Field label='Channel order'>
                  <ChannelOrderRef order={email.ChannelOrder} href={`/channel-orders/${email.ChannelOrder.id}`} />
                  {' '}<ChannelOrderStatusIcon status={email.ChannelOrder.status} size='small' />
                </Field>
              )}
              {email.error && <Typography color='error'><strong>Error:</strong> {email.error}</Typography>}
            </div>
            <div className='flex flex-col items-end gap-4'>
              <EmailStatusChip status={email.status} size='medium' />
              <InboundEmailActions email={email} deletable afterDeleteHref='/channel-emails' />
            </div>
          </CardContent>
        </Card>
      </Grid>
      <Grid size={{ xs: 12 }}>
        <EmailSourceView email={email} />
      </Grid>
    </Grid>
  )
}
