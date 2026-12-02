'use client'

import { useEffect, useState } from 'react'

import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Typography from '@mui/material/Typography'

import { format } from 'date-fns'

import DateField from '@/components/DateField'
import TimeField from '@/components/TimeField'

// When a Shipment step (or several Shipments' step) was done: a date and
// time, now to start with, so it can be recorded after the fact. The
// server holds it to no later than now and no earlier than the
// Shipment's last step (libs/shipments.js's markShipment()).
// onConfirm( ISO date-time ).
export default function MarkShipmentDialog( {open, title, children, confirmText = 'Mark', disabled, onClose, onConfirm} )
{
  const [date, setDate] = useState( '' )
  const [time, setTime] = useState( '' )

  useEffect( () => {
    if( !open )
      return

    const now = new Date()

    setDate( format( now, 'yyyy-MM-dd' ) )
    setTime( format( now, 'HH:mm' ) )
  }, [open] )

  // A date-time with no zone is read as local time
  const at = date && time ? new Date( `${date}T${time}` ) : null
  const valid = at && !Number.isNaN( at.getTime() )

  return (
    <Dialog open={open} onClose={() => !disabled && onClose()} maxWidth='xs' fullWidth closeAfterTransition={false}>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent className='flex flex-col gap-4'>
        {children && <Typography color='text.secondary'>{children}</Typography>}
        <div className='flex gap-4 pbs-2'>
          <DateField label='Date' size='small' value={date} onChange={setDate} maxDate={format( new Date(), 'yyyy-MM-dd' )} boxProps={{className: 'flex-1'}} fullWidth />
          <TimeField label='Time' size='small' value={time} onChange={setTime} boxProps={{className: 'flex-1'}} fullWidth />
        </div>
      </DialogContent>
      <DialogActions>
        <Button color='secondary' disabled={disabled} onClick={onClose}>Cancel</Button>
        <Button variant='contained' disabled={disabled || !valid} onClick={() => onConfirm( at.toISOString() )}>{confirmText}</Button>
      </DialogActions>
    </Dialog>
  )
}
