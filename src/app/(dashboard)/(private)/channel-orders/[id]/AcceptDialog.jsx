'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import FormControlLabel from '@mui/material/FormControlLabel'
import InputAdornment from '@mui/material/InputAdornment'
import MenuItem from '@mui/material/MenuItem'
import Select from '@mui/material/Select'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

import { addDays, format, parseISO } from 'date-fns'

import { acceptChannelOrder, readAcceptPreview, searchCustomers } from '@/db/actions/channelOrder'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import tableStyles from '@core/styles/table.module.css'
import DateField from '@/components/DateField'
import { defaultShipDate } from '@/utils/shipDate'
import { unitInputProps } from '@/utils/units'

const PRESET_DAYS = [30, 60, 90]

const QBO_LABELS = {SalesReceipt: 'sales receipt', Invoice: 'invoice (with its payment)', Estimate: 'estimate'}

const REASONS = {'buyer ID': 'same buyer ID', email: 'same email', channel: 'the channel', company: 'same company', name: 'same name'}

// Accepting a Channel Order into an Order (libs/channelOrders/accept.js):
// confirm the customer (preselected when the channel's buyer ID or email
// matches someone, or the channel itself is the customer), the promised
// date, and quantities where the channel sent none. Blocked, with the
// reasons, while lines are unmatched or missing. Class-seat lines enroll
// the customer (and a guest seat per extra unit) in their class instead;
// an order of nothing else needs no promised date and makes no Order.
export default function AcceptDialog( {order, open, onClose} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [preview, setPreview] = useState( null )
  const [customer, setCustomer] = useState( null )
  const [promisedDate, setPromisedDate] = useState( '' )
  const [leadTime, setLeadTime] = useState( null )   // 30 | 60 | 90 | 'custom' | null
  const [customAmount, setCustomAmount] = useState( '' )
  const [customUnit, setCustomUnit] = useState( 'weeks' )
  const [quantities, setQuantities] = useState( {} )
  const [search, setSearch] = useState( '' )
  const [found, setFound] = useState( [] )
  const [quickbooks, setQuickbooks] = useState( true )

  const newOption = useMemo( () => preview && ({
    id: 'new',
    label: `New customer: ${[preview.newCustomer.company, preview.newCustomer.name].filter( Boolean ).join( ' — ' ) || 'from the buyer'}`,
    email: preview.newCustomer.email,
  }), [preview] )

  useEffect( () => {
    if( !open )
      return

    setPreview( null )
    readAcceptPreview( order.id ).then( p => {
      setPreview( p )
      setPromisedDate( p.promisedDate ?? '' )
      setLeadTime( null )
      setCustomAmount( '' )
      setQuantities( {} )
      setQuickbooks( !!p.qbo?.connected )
      setCustomer( p.candidates.find( c => c.id === p.customerId ) ?? null )
    } )
  }, [open, order.id] )

  // Search People as the customer box is typed into
  useEffect( () => {
    if( search.trim().length < 2 )
      return setFound( [] )

    const timer = setTimeout( () => searchCustomers( search ).then( setFound ), 300 )

    return () => clearTimeout( timer )
  }, [search] )

  const options = useMemo( () => {
    if( !preview )
      return []

    const ids = new Set( preview.candidates.map( c => c.id ) )

    return [newOption, ...preview.candidates, ...found.filter( f => !ids.has( f.id ) )]
  }, [preview, found, newOption] )

  // A lead time sets the promised date to the order date plus that many
  // days; picking a date by hand afterwards clears the selection.
  function chooseLeadTime( value )
  {
    setLeadTime( value )

    if( value === 'custom' )
      applyCustom( customAmount, customUnit )
    else
      setPromisedDate( addLeadDays( value ) )
  }

  function applyCustom( amount, unit )
  {
    setCustomAmount( amount )
    setCustomUnit( unit )

    const n = Number( amount )

    if( amount !== '' && Number.isInteger( n ) && n > 0 )
      setPromisedDate( addLeadDays( unit === 'weeks' ? n * 7 : n ) )
  }

  function addLeadDays( days )
  {
    const base = order.orderedOn ? parseISO( order.orderedOn ) : new Date()

    return format( addDays( base, days ), 'yyyy-MM-dd' )
  }

  const missingQuantity = preview?.lines.some( l => l.quantity === null && !(Number( quantities[l.id] ) > 0) )
  const blocking = preview?.blocking.filter( b => !/needs a quantity/.test( b ) ) ?? []

  function submit()
  {
    startTransition( async () => {
      const result = await acceptChannelOrder( order.id, {customerId: customer.id, promisedDate, quantities, quickbooks: quickbooks && !!preview.qbo?.connected} )
        .catch( error => ({error: `${error.message} - reload to see whether it was accepted`}) )

      announceNavCountsChanged()

      if( result.error )
        return toast.error( result.error )

      const seats = result.seatCount ? `${result.seatCount} class seat${result.seatCount === 1 ? '' : 's'} enrolled` : null
      const substrates = result.substrateOrderIds?.length ? `substrate${result.substrateOrderIds.length === 1 ? '' : 's'} on Order ${result.substrateOrderIds.map( id => `#${id}` ).join( ', ' )}` : null

      toast.success( [result.orderId && `Accepted as Order #${result.orderId}`, seats, substrates].filter( Boolean ).join( '; ' ) || 'Accepted - already enrolled' )
      announceQbo( result.qbo )
      onClose()
      router.refresh()
    } )
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle>{preview && !preview.makesOrder ? 'Accept: enroll in class' : 'Accept into an Order'}</DialogTitle>
      <DialogContent className='flex flex-col gap-5'>
        {!preview ? <div className='flex justify-center p-6'><CircularProgress /></div> : (
          <>
            {blocking.map( b => <Alert key={b} severity='warning'>{b}</Alert> )}

            <div className='flex flex-col gap-1'>
              <Autocomplete
                options={options}
                value={customer}
                onChange={(e, value) => setCustomer( value )}
                onInputChange={(e, value, reason) => reason === 'input' && setSearch( value )}
                filterOptions={x => x}
                getOptionLabel={o => o.label}
                getOptionKey={o => o.id}
                isOptionEqualToValue={(o, v) => o.id === v.id}
                renderOption={({key, ...props}, o) => (
                  <li key={key} {...props}>
                    <div className='flex flex-col'>
                      <span>{o.label}{o.reason && <Chip size='small' variant='tonal' color='success' label={REASONS[o.reason]} className='mis-2' />}</span>
                      {o.email && <small className='text-textSecondary'>{o.email}</small>}
                    </div>
                  </li>
                )}
                renderInput={params => <TextField {...params} label='Customer' placeholder='Search people by name, company or email' />}
              />
              <Typography variant='body2' color='text.secondary'>
                {customer?.reason
                  ? `Matched by ${REASONS[customer.reason]}.`
                  : !customer && preview.candidates.length ? 'Possible matches are listed - or create a new customer.' : null}
                {preview.role && ` Will be marked ${preview.role}.`}
              </Typography>
            </div>

            {preview.makesOrder && <div className='flex flex-col gap-3'>
              <Typography>
                <strong>Order date:</strong> {order.orderedOn ? format( parseISO( order.orderedOn ), 'EEE, MMM d, yyyy' ) : 'not given (lead times count from today)'}
              </Typography>

              <div className='flex flex-wrap items-center gap-3'>
                <ToggleButtonGroup
                  size='small'
                  exclusive
                  value={leadTime}
                  onChange={(e, value) => value !== null && chooseLeadTime( value )}
                >
                  {PRESET_DAYS.map( d => <ToggleButton key={d} value={d}>+{d} days</ToggleButton> )}
                  <ToggleButton value='custom'>Custom</ToggleButton>
                </ToggleButtonGroup>

                {leadTime === 'custom' && (
                  <TextField
                    size='small'
                    type='number'
                    label='Lead time'
                    value={customAmount}
                    onChange={e => applyCustom( e.target.value, customUnit )}
                    sx={{inlineSize: 200}}
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position='end'>
                          <Select
                            variant='standard'
                            disableUnderline
                            sx={{'& .MuiSelect-select': {paddingInlineEnd: '40px !important'}}}
                            value={customUnit}
                            onChange={e => applyCustom( customAmount, e.target.value )}
                          >
                            <MenuItem value='days'>days</MenuItem>
                            <MenuItem value='weeks'>weeks</MenuItem>
                          </Select>
                        </InputAdornment>
                      ),
                    }}
                  />
                )}
              </div>

              <DateField
                label='Promised date'
                clearable
                value={promisedDate}
                onChange={date => {
                  setPromisedDate( date )
                  setLeadTime( null )
                }}
                helperText={`${order.requestedShipDate ? `The channel asked for: ${order.requestedShipDate}. ` : ''}Leave blank to ship by default on ${defaultShipDate( order.orderedOn ?? new Date() )}, 3 business days after the order.`}
                slotProps={{inputLabel: {shrink: true}}}
                boxProps={{sx: {maxInlineSize: 320}}}
              />
            </div>}

            <table className={tableStyles.table}>
              <thead><tr><th>Product</th><th>Quantity</th><th>Pieces</th></tr></thead>
              <tbody>
                {preview.lines.map( line => line.classSeat ? (
                  <tr key={line.id}>
                    <td>
                      {line.liveClass ? `Class: ${line.liveClass.name} (#${line.liveClass.id})` : <Chip size='small' variant='tonal' color='warning' label={`no class matched: ${line.description}`} />}
                      {line.existingSeats.length > 0 && (
                        <Typography variant='body2' color='text.secondary'>
                          Already enrolled by hand: {line.existingSeats.map( a => a.name || a.email || 'unnamed' ).join( ', ' )}
                          {customer && customer.id !== 'new' && line.existingSeats.some( a => a.customerId === customer.id ) && ' - the customer\'s own seat counts toward these'}
                        </Typography>
                      )}
                    </td>
                    <td>{line.quantity ?? '—'} seat{line.quantity === 1 ? '' : 's'}</td>
                    <td><Typography variant='body2' color='text.secondary'>{line.quantity > 1 ? `the customer + ${line.quantity - 1} guest${line.quantity === 2 ? '' : 's'}` : 'the customer'}</Typography></td>
                  </tr>
                ) : (
                  <tr key={line.id}>
                    <td>{line.product ? `${line.product.name} (${line.product.sku})` : <Chip size='small' variant='tonal' color='warning' label={`unmatched: ${line.sku || line.description}`} />}</td>
                    <td>
                      {line.quantity !== null ? line.quantity : (
                        <TextField
                          size='small'
                          type='number'
                          placeholder='Qty'
                          value={quantities[line.id] ?? ''}
                          onChange={e => setQuantities( q => ({...q, [line.id]: e.target.value}) )}
                          InputProps={unitInputProps( line.product?.units )}
                          sx={{inlineSize: 140}}
                        />
                      )}
                    </td>
                    <td>{line.makesPieces ? (line.quantity ?? quantities[line.id] ?? '—') : <Typography variant='body2' color='text.secondary'>none (not a production item)</Typography>}</td>
                  </tr>
                ) )}
              </tbody>
            </table>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {preview?.qbo && (
          <FormControlLabel
            className='mie-auto'
            disabled={!preview.qbo.connected}
            control={<Checkbox checked={quickbooks && preview.qbo.connected} onChange={e => setQuickbooks( e.target.checked )} />}
            label={preview.qbo.connected
              ? `Start a QuickBooks ${QBO_LABELS[preview.qbo.type]}${preview.qbo.environment === 'production' ? '' : ' (sandbox)'}`
              : 'QuickBooks isn\'t connected (Settings)'}
          />
        )}
        <Button color='secondary' onClick={onClose}>Cancel</Button>
        <Button variant='contained' disabled={!preview || blocking.length > 0 || missingQuantity || !customer || isPending} onClick={submit}>
          Accept
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// Toasts what became of the QuickBooks document (see
// libs/quickbooksSales.js): made, with any warnings, or why not.
export function announceQbo( qbo )
{
  if( !qbo )
    return

  if( qbo.error )
    return toast.error( `QuickBooks: ${qbo.error}`, {autoClose: false} )

  const label = {SalesReceipt: 'Sales Receipt', Invoice: 'Invoice', Estimate: 'Estimate'}[qbo.type]

  toast.success( `QuickBooks ${label} ${qbo.docNumber ?? ''} started${qbo.paymentId ? ', with its payment' : ''}` )
  qbo.warnings?.forEach( w => toast.warning( `QuickBooks: ${w}`, {autoClose: false} ) )
}
