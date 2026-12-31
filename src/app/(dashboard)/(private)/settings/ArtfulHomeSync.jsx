'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

import { useConfirm } from '@/contexts/confirmContext'
import { checkArtfulHome, setArtfulHomeSync } from '@/db/actions/artfulHome'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import When from '../proposals/When'

// The Artful Home sync's switch, and how its last check went
// (libs/channelOrders/artfulhomeSync.js)
export default function ArtfulHomeSync( {sync} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()

  async function toggle()
  {
    if( !sync.enabled && !await confirm( 'Turn on the Artful Home sync? The console will sign in to Artist Center by itself, once a day and when an order arrives. Do this only once Artful Home has agreed to it.', {confirmText: 'Turn On'} ) )
      return

    run( () => setArtfulHomeSync( !sync.enabled ), () => sync.enabled ? 'Artful Home sync turned off' : 'Artful Home sync turned on' )
  }

  function run( action, message )
  {
    startTransition( async () => {
      const result = await action().catch( error => ({error: error.message}) )

      if( result.error )
        toast.error( result.error )
      else
        toast.success( message( result ) )

      announceNavCountsChanged()
      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader
        title='Artful Home'
        subheader='Reads our orders’ ship dates, prices and status from Artist Center, once a day and when an order arrives. Promised dates follow theirs. It never changes anything there.'
        action={<Chip size='small' variant='tonal' color={sync.enabled ? 'success' : 'secondary'} label={sync.enabled ? 'On' : 'Off'} />}
      />
      <CardContent className='flex flex-col gap-4'>
        {sync.error && <Alert severity={sync.enabled ? 'warning' : 'error'}>{sync.enabled ? 'The last check failed: ' : 'Stopped: '}{sync.error}</Alert>}
        {!sync.configured ? (
          <Alert severity='warning'>ARTFULHOME_EXTRANET, ARTFULHOME_USERNAME and ARTFULHOME_PASSWORD aren&apos;t all set on this server.</Alert>
        ) : (
          <div className='flex flex-wrap items-center gap-4'>
            <Button variant='outlined' color={sync.enabled ? 'secondary' : 'primary'} disabled={isPending} onClick={toggle}>{sync.enabled ? 'Turn off' : 'Turn on'}</Button>
            {sync.enabled && (
              <Button variant='outlined' disabled={isPending} onClick={() => run( checkArtfulHome, r => r.skipped ? 'The sync is off' : `Checked ${r.checked} orders` )} startIcon={<i className='ri-refresh-line' />}>
                {isPending ? 'Checking…' : 'Check now'}
              </Button>
            )}
            <Typography variant='body2' color='text.secondary'>{sync.checkedAt ? <>Last full check: <When at={sync.checkedAt} /></> : 'Not checked yet'}</Typography>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
