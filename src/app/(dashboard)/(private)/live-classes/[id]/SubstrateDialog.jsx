'use client'

import { useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

import { updateSeatSubstrate } from '@/db/actions/liveClass'

const EDGES = [
  {value: '', label: 'Undecided'},
  {value: 'silver', label: 'Silver'},
  {value: 'gold', label: 'Gold'},
]

// Where a piece already under way ended up, as a sentence; '' if there was none
export const keptOnMessage = keptOn => keptOn ? `The piece already under way is now on Order #${keptOn}` : ''

// Changes what a class seat's student makes their piece on, its edge and
// their colors. `seat` is the LiveClassAttendee and `view` its entry from
// readClassSubstrates(). When the substrate is changed after work on it
// began, it asks what becomes of that piece.
export default function SubstrateDialog( {seat, view, options, name, onClose} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [substrate, setSubstrate] = useState( view.product )
  const [edge, setEdge] = useState( seat.substrateColor ?? '' )
  const [colorNotes, setColorNotes] = useState( seat.colorNotes ?? '' )
  const [invoiceNumber, setInvoiceNumber] = useState( seat.qboInvoiceNumber ?? '' )
  const [giveTo, setGiveTo] = useState( 'stock' )

  const changed = (substrate?.id ?? null) !== (view.product?.id ?? null)

  // One no longer offered (hidden since, say) still shows
  const choices = view.product && !options.some( o => o.id === view.product.id ) ? [view.product, ...options] : options

  function save()
  {
    startTransition( async () => {
      const result = await updateSeatSubstrate( seat.id, {
        substrateId: substrate?.id ?? null,
        substrateColor: edge || null,
        colorNotes,
        ...(invoiceNumber.trim() !== (seat.qboInvoiceNumber ?? '') && {invoiceNumber}),
        giveTo: changed && view.started && giveTo !== 'stock' ? Number( giveTo ) : null,
      } ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( ['Substrate saved', keptOnMessage( result.keptOn )].filter( Boolean ).join( '. ' ) )
      onClose()
      router.refresh()
    } )
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth='sm'>
      <DialogTitle>
        Substrate
        <Typography variant='body2' color='text.secondary'>{name}</Typography>
      </DialogTitle>
      <DialogContent className='flex flex-col gap-5'>
        <Autocomplete
          className='mbs-1'
          options={choices}
          value={substrate}
          onChange={(e, value) => setSubstrate( value )}
          getOptionLabel={o => `${o.sku} - ${o.name}`}
          getOptionKey={o => o.id}
          isOptionEqualToValue={(o, v) => o.id === v.id}
          renderInput={params => <TextField {...params} label='Substrate' placeholder='None' helperText='Leave blank if they aren&apos;t making a piece' />}
        />

        {changed && view.started && (
          <Alert severity='warning' icon={false}>
            <Typography>Their {view.product.name} is already in {view.phase}. What should happen to it?</Typography>
            <RadioGroup value={giveTo} onChange={e => setGiveTo( e.target.value )}>
              <FormControlLabel value='stock' control={<Radio size='small' />} label='Finish it for stock, on an order of its own' />
              {view.takers.map( t => <FormControlLabel key={t.id} value={String( t.id )} control={<Radio size='small' />} label={`Give it to ${t.label}`} /> )}
            </RadioGroup>
          </Alert>
        )}

        <div className='flex items-center gap-3'>
          <Typography id='substrate-edge'>Edge</Typography>
          <ToggleButtonGroup exclusive size='small' color='primary' value={edge} onChange={(e, value) => value !== null && setEdge( value )} aria-labelledby='substrate-edge'>
            {EDGES.map( o => <ToggleButton key={o.value} value={o.value} className='plb-1 pli-3'>{o.label}</ToggleButton> )}
          </ToggleButtonGroup>
        </div>

        <TextField fullWidth multiline minRows={2} label='Color notes' value={colorNotes} onChange={e => setColorNotes( e.target.value )} />
        {!seat.channelOrderLineId && (
          <TextField
            size='small'
            label='QuickBooks invoice number'
            value={invoiceNumber}
            onChange={e => setInvoiceNumber( e.target.value )}
            helperText='Found by itself when it&apos;s due on the first day of class and names them. Otherwise, enter it here.'
          />
        )}
        {seat.upgradeNotes && <Typography variant='body2' color='text.secondary'>Upgrade notes: {seat.upgradeNotes}</Typography>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color='secondary'>Cancel</Button>
        <Button variant='contained' disabled={isPending} onClick={save}>{isPending ? 'Saving...' : 'Save'}</Button>
      </DialogActions>
    </Dialog>
  )
}
