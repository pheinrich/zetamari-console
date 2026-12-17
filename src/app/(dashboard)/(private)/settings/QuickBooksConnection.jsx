import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

// The console's QuickBooks Online connection (libs/quickbooks.js): which
// company, which environment, and Connect/Reconnect. /api/qbo/callback
// returns here with ?qbo=connected or what went wrong.
export default function QuickBooksConnection( {connection, outcome} )
{
  return (
    <Card>
      <CardHeader
        title='QuickBooks'
        subheader='Accepting a channel order starts its sales receipt, invoice or estimate in QuickBooks Online.'
        action={connection.configured && <Chip size='small' variant='tonal' color={connection.environment === 'production' ? 'success' : 'info'} label={connection.environment} />}
      />
      <CardContent className='flex flex-col gap-4'>
        {outcome && (
          <Alert severity={outcome === 'connected' ? 'success' : 'error'}>
            {outcome === 'connected' ? `QuickBooks connected${connection.companyName ? ` (${connection.companyName})` : ''}` : `Couldn't connect QuickBooks: ${outcome}`}
          </Alert>
        )}
        {!connection.configured ? (
          <Alert severity='warning'>{'QBO_CLIENT_ID and QBO_CLIENT_SECRET aren\'t set on this server.'}</Alert>
        ) : (
          <div className='flex flex-wrap items-center gap-4'>
            <Chip
              variant='tonal'
              color={connection.connected ? 'success' : 'warning'}
              label={connection.connected ? `Connected: ${connection.companyName ?? 'QuickBooks'}` : 'Not connected'}
            />
            <Button variant='outlined' href='/api/qbo/connect' startIcon={<i className='ri-links-line' />}>
              {connection.connected ? 'Reconnect' : 'Connect QuickBooks'}
            </Button>
            {connection.environment !== 'production' && (
              <Typography variant='body2' color='text.secondary'>Sandbox: documents go to the test company, not the real books.</Typography>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
