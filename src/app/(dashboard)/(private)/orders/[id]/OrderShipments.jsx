'use client'

import { useEffect, useRef, useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import {
  createShipment, deleteShipment, markShipment, revertShipment, setShipmentLinePicked, updateShipment,
} from '@/db/actions/shipment'
import { announceNavCountsChanged } from '@/hooks/useNavCounts'
import { useConfirm } from '@/contexts/confirmContext'
import NumberSpinner from '@/components/NumberSpinner'
import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import MarkShipmentDialog from '../../shipments/MarkShipmentDialog'
import {
  CARRIER_MODES, SHIPMENT_STEPS, STEP_COLORS, TRANSPORT_MODES, TRANSPORT_MODE_LABELS, addressLines, whyNotMark,
} from '@/utils/shipments'

const ADDRESS_FIELDS = [
  ['name', 'Name'], ['company', 'Company'], ['street1', 'Street'], ['street2', 'Street (2)'],
  ['city', 'City'], ['state', 'State'], ['postalCode', 'Postal code'], ['country', 'Country'],
]

// How a Shipment's products sort, column by column
const SHIPMENT_LINE_SORTS = {
  sku: l => l.Product?.sku,
  product: l => l.Product?.name,
  quantity: l => Number( l.quantity ),
  picked: l => Number( l.picked ),
}

const FULFILLMENT_TEXT = {
  shipped: 'Shipped',
  'partly shipped': 'Partly shipped',
  'in fulfillment': 'Being fulfilled',
}

// An Order's Shipments - see CONTEXT.md's Shipment entry. A new one
// carries everything the Order has left; picking is done row by row -
// each product's pick count stepped up as it's collected - and packing
// it trims it to what was picked, leaving the rest for another. Then
// Paperwork and Hand-off a step at a time, the last undoable. Its
// ship-to, transport, carrier and tracking are edited in place.
export default function OrderShipments( {order} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const [addressing, setAddressing] = useState( null )   // the Shipment whose ship-to is being edited
  const [marking, setMarking] = useState( null )   // {shipment, step} being marked done
  const [, startRefresh] = useTransition()
  const [edits, setEdits] = useState( {} )   // shipment id -> {field: value} saved but not yet back from the server

  // An edit is shown until the refreshed Order carries it
  useEffect( () => {
    setEdits( current => {
      const left = {}

      for( const [id, fields] of Object.entries( current ) )
      {
        const shipment = order.shipments.find( s => String( s.id ) === id )

        // A blank is stored as null
        const pending = Object.fromEntries( Object.entries( fields ).filter( ([field, value]) => shipment && (shipment[field] || null) !== (value || null) ) )

        if( Object.keys( pending ).length )
          left[id] = pending
      }

      return left
    } )
  }, [order] )

  const allocated = order.fulfillment.allocated
  const left = order.lines.reduce( (n, l) => n + Math.max( 0, Number( l.quantity ) - (allocated[l.productId] ?? 0) ), 0 )

  const status = [
    FULFILLMENT_TEXT[order.fulfillment.status] ?? 'Nothing shipped yet',
    order.completedOn ? `on ${order.completedOn}` : null,
    left ? `${left} ${left === 1 ? 'item' : 'items'} not on a shipment` : null,
  ].filter( Boolean ).join( ' · ' )

  // Runs a server action, then reports and refreshes
  function act( work, success )
  {
    startTransition( async () => {
      const result = await work()

      if( result.error )
        return toast.error( result.error )

      if( success )
        toast.success( typeof success === 'function' ? success( result ) : success )

      announceNavCountsChanged()
      setAddressing( null )
      setMarking( null )
      router.refresh()
    } )
  }

  // A pick count saved in the background - the counter already shows it,
  // so nothing waits on the save or the refresh after it. -> the result
  async function pick( line, picked )
  {
    const result = await setShipmentLinePicked( line.id, picked )

    if( result.error )
      toast.error( result.error )

    startRefresh( () => router.refresh() )

    return result
  }

  // A transport, carrier or tracking edit, saved in the background like a
  // pick: shown at once, and nothing is disabled while it saves - so Tab
  // from one field lands in the next, rather than on a field disabled
  // under it.
  async function update( shipment, fields )
  {
    setEdits( current => ({...current, [shipment.id]: {...current[shipment.id], ...fields}}) )

    const result = await updateShipment( shipment.id, fields )

    if( result.error )
    {
      toast.error( result.error )
      setEdits( ({[shipment.id]: _, ...rest}) => rest )
    }

    startRefresh( () => router.refresh() )
  }

  async function remove( shipment )
  {
    if( await confirm( `Delete Shipment #${shipment.id}? Its products go back to being unshipped.`, {confirmText: 'Delete', destructive: true} ) )
      act( () => deleteShipment( shipment.id ), `Deleted Shipment #${shipment.id}` )
  }

  return (
    <Card>
      <CardHeader
        title='Shipments'
        subheader={status}
        action={(
          <Button
            variant='outlined'
            disabled={isPending || !left}
            onClick={() => act( () => createShipment( order.id, {} ), r => `Created Shipment #${r.shipmentId}` )}
            startIcon={<i className='ri-add-line' />}
          >
            New shipment
          </Button>
        )}
      />
      <CardContent className='flex flex-col gap-4'>
        {!order.shipments.length && <Typography color='text.secondary'>No shipments yet</Typography>}
        {order.shipments.map( shipment => (
          <ShipmentPanel
            key={shipment.id}
            shipment={edits[shipment.id] ? {...shipment, ...edits[shipment.id]} : shipment}
            disabled={isPending}
            onPick={pick}
            onAdvance={step => setMarking( {shipment, step} )}
            onRevert={() => act( () => revertShipment( shipment.id ), r => `Shipment #${shipment.id}: back to ${r.step}` )}
            onEditAddress={() => setAddressing( shipment )}
            onUpdate={fields => update( shipment, fields )}
            onDelete={() => remove( shipment )}
          />
        ) )}
      </CardContent>
      <MarkShipmentDialog
        open={marking !== null}
        title={marking && `Shipment #${marking.shipment.id}: ${marking.step.action.toLowerCase()}`}
        confirmText={marking && `Mark ${marking.step.action.toLowerCase()}`}
        disabled={isPending}
        onClose={() => setMarking( null )}
        onConfirm={at => act(
          () => markShipment( marking.shipment.id, marking.step.step, at ),
          r => `Shipment #${marking.shipment.id}: ${r.step} done`
        )}
      >
        When was it {marking?.step.action.toLowerCase()}?
        {marking && !marking.shipment.packedAt && marking.shipment.Lines.some( l => l.picked < l.quantity ) && (
          <> Whatever hasn&#39;t been picked comes off this shipment, left for another.</>
        )}
      </MarkShipmentDialog>
      <AddressDialog
        open={addressing !== null}
        shipment={addressing}
        disabled={isPending}
        onClose={() => setAddressing( null )}
        onSave={shipTo => act( () => updateShipment( addressing.id, {shipTo} ), `Updated Shipment #${addressing.id}'s ship-to` )}
      />
    </Card>
  )
}

function ShipmentPanel( {shipment, disabled, onPick, onAdvance, onRevert, onEditAddress, onUpdate, onDelete} )
{
  const index = SHIPMENT_STEPS.findIndex( s => s.step === shipment.step )
  const next = SHIPMENT_STEPS[index]?.step === 'Picking' ? SHIPMENT_STEPS[1] : SHIPMENT_STEPS[index]   // Picking is done by the rows
  const blocked = next && whyNotMark( shipment, next.step )   // e.g. nothing picked yet, or no transport mode for Paperwork
  const last = SHIPMENT_STEPS.filter( s => shipment[s.doneAt] ).at( -1 )
  const undo = last?.step === 'Picking' ? null : last   // un-picking is unchecking
  const pickable = !shipment.packedAt
  const pickedRows = shipment.Lines.filter( l => l.picked >= l.quantity ).length
  const shipTo = addressLines( shipment.shipTo )
  const {sorted, sort, onSort} = useSort( shipment.Lines, SHIPMENT_LINE_SORTS )

  return (
    <div id={`shipment-${shipment.id}`} className='flex flex-col gap-3 rounded border border-solid border-divider p-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='flex flex-wrap items-center gap-3'>
          <Typography variant='h6'>Shipment #{shipment.id}</Typography>
          <Chip size='small' variant='tonal' color={STEP_COLORS[shipment.step]} label={shipment.step === 'Done' ? 'Handed off' : shipment.step} />
          {shipment.transportMode && <Chip size='small' variant='outlined' label={TRANSPORT_MODE_LABELS[shipment.transportMode]} />}
        </div>
        <div className='flex items-center gap-1'>
          {shipment.step === 'Picking' && (
            <Typography variant='body2' color='text.secondary' className='mie-2'>
              {pickedRows} of {shipment.Lines.length} picked - whatever isn&#39;t picked when it&#39;s packed is left for another shipment
            </Typography>
          )}
          {next && (
            <Tooltip title={blocked ?? ''}>
              <span>
                <Button size='small' variant='contained' disabled={disabled || !!blocked} onClick={() => onAdvance( next )}>
                  Mark {next.action.toLowerCase()}
                </Button>
              </span>
            </Tooltip>
          )}
          {undo && (
            <Tooltip title={`Undo ${undo.step}`}>
              <span>
                <IconButton size='small' disabled={disabled} onClick={onRevert}>
                  <i className='ri-arrow-go-back-line text-[22px] text-textSecondary' />
                </IconButton>
              </span>
            </Tooltip>
          )}
          {!shipment.packedAt && (
            <Tooltip title='Delete'>
              <span>
                <IconButton size='small' disabled={disabled} onClick={onDelete}>
                  <i className='ri-delete-bin-7-line text-[22px] text-textSecondary' />
                </IconButton>
              </span>
            </Tooltip>
          )}
        </div>
      </div>

      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <SortHeader id='sku' sort={sort} onSort={onSort}>SKU</SortHeader>
              <SortHeader id='product' sort={sort} onSort={onSort}>Product</SortHeader>
              <SortHeader id='quantity' sort={sort} onSort={onSort} className='text-center'>Quantity</SortHeader>
              <SortHeader id='picked' sort={sort} onSort={onSort} className='text-center'>Picked</SortHeader>
            </tr>
          </thead>
          <tbody>
            {sorted.map( line => (
              <tr key={line.id}>
                <td className='whitespace-nowrap'>{line.Product?.sku}</td>
                <td className='whitespace-normal'>{line.Product?.name}</td>
                <td className='text-center'>{line.quantity} {line.Product?.units && line.Product.units !== 'each' ? line.Product.units : ''}</td>
                <td className='text-center'>
                  <PickCounter line={line} disabled={disabled || !pickable} onPick={onPick} />
                </td>
              </tr>
            ) )}
          </tbody>
        </table>
      </div>

      <div className='flex flex-wrap items-start gap-x-10 gap-y-3'>
        <div className='flex flex-col'>
          <div className='flex items-center gap-1'>
            <Typography variant='body2' color='text.secondary'>Ship to</Typography>
            <Tooltip title='Edit ship-to'>
              <span>
                <IconButton size='small' disabled={disabled} onClick={onEditAddress} aria-label='Edit ship-to'>
                  <i className='ri-pencil-line text-base text-textSecondary' />
                </IconButton>
              </span>
            </Tooltip>
          </div>
          {shipTo.length ? shipTo.map( (line, i) => <Typography key={i}>{line}</Typography> ) : <Typography>—</Typography>}
        </div>
        <TextField
          select
          size='small'
          label='Transport'
          value={shipment.transportMode ?? ''}
          disabled={disabled}
          onChange={e => onUpdate( {transportMode: e.target.value || null} )}
          sx={{minInlineSize: 180}}
        >
          <MenuItem value=''>Not decided yet</MenuItem>
          {TRANSPORT_MODES.map( m => <MenuItem key={m} value={m}>{TRANSPORT_MODE_LABELS[m]}</MenuItem> )}
        </TextField>
        {CARRIER_MODES.has( shipment.transportMode ) && (
          <>
            <CommitField label='Carrier' value={shipment.carrier} disabled={disabled} onCommit={carrier => onUpdate( {carrier} )} />
            <CommitField label='Tracking number' value={shipment.tracking} disabled={disabled} onCommit={tracking => onUpdate( {tracking} )} />
          </>
        )}
        {shipment.notes && (
          <div className='flex flex-col max-is-[480px]'>
            <Typography variant='body2' color='text.secondary'>Notes</Typography>
            <Typography className='whitespace-pre-wrap'>{shipment.notes}</Typography>
          </div>
        )}
      </div>
    </div>
  )
}

// A text field saved on leaving it, or on Enter, when it changed; Escape
// puts back what's stored.
function CommitField( {label, value, disabled, onCommit} )
{
  const [text, setText] = useState( value ?? '' )

  useEffect( () => setText( value ?? '' ), [value] )

  function commit()
  {
    if( text.trim() !== (value ?? '').trim() )
      onCommit( text.trim() )
  }

  return (
    <TextField
      size='small'
      label={label}
      value={text}
      disabled={disabled}
      onChange={e => setText( e.target.value )}
      onBlur={commit}
      onKeyDown={e => {
        if( e.key === 'Enter' )
          e.currentTarget.querySelector( 'input' )?.blur()
        else if( e.key === 'Escape' )
          setText( value ?? '' )
      }}
    />
  )
}

// How much of a row has been picked, as a number spinner - tinted red
// while none is, amber while some is, green once all of it is. It's held
// to what can be picked: for a built product, its Pieces that are Ready;
// for a tracked one, what's on hand (which already excludes what this row
// picked before). A fractional quantity's last step picks just the rest.
//
// The count changes the moment it's stepped or typed; changes in quick
// succession are saved together, once they stop (SAVE_DELAY), and a
// failed save puts the count back to what's stored.
const SAVE_DELAY = 400

function PickCounter( {line, disabled, onPick} )
{
  const [value, setValue] = useState( line.picked )
  const timer = useRef( null )
  const saving = useRef( 0 )
  const stored = useRef( line.picked )

  stored.current = line.picked

  // A refresh brings the stored count - unless a newer one is still on its way
  useEffect( () => {
    if( !timer.current && !saving.current )
      setValue( line.picked )
  }, [line.picked] )

  useEffect( () => () => clearTimeout( timer.current ), [] )

  function step( n )
  {
    setValue( n )
    clearTimeout( timer.current )

    timer.current = setTimeout( async () => {
      timer.current = null
      saving.current++

      const result = await onPick( line, n )

      saving.current--

      if( result?.error && !timer.current && !saving.current )
        setValue( stored.current )
    }, SAVE_DELAY )
  }

  const limit = line.makesPieces ? line.ready : line.onHand === null ? Infinity : line.picked + Math.max( 0, line.onHand )
  const most = Math.min( line.quantity, limit )
  const color = value >= line.quantity ? 'success' : value > 0 ? 'warning' : 'error'

  const limited = value < line.quantity && value >= most
  const why = line.makesPieces ? 'No more of its pieces are Ready' : 'No more in stock'

  return (
    <div className='flex justify-center'>
      <Tooltip title={limited ? why : ''}>
        <span>
          <NumberSpinner
            size='small'
            value={value}
            min={0}
            max={most}
            step={1}
            disabled={disabled}
            color={color}
            inputWidth='3.5rem'
            aria-label='Picked'
            onValueChange={n => n !== null && n !== value && step( Math.min( most, Math.max( 0, n ) ) )}
          />
        </span>
      </Tooltip>
    </div>
  )
}

// A Shipment's ship-to, field by field.
function AddressDialog( {open, shipment, disabled, onClose, onSave} )
{
  const [shipTo, setShipTo] = useState( {} )

  useEffect( () => {
    if( open )
      setShipTo( shipment?.shipTo ?? {} )
  }, [open, shipment] )

  return (
    <Dialog open={open} onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle>{shipment && `Shipment #${shipment.id}: ship to`}</DialogTitle>
      <DialogContent>
        <div className='grid grid-cols-1 gap-4 pbs-2 sm:grid-cols-2'>
          {ADDRESS_FIELDS.map( ([key, label]) => (
            <TextField key={key} size='small' label={label} value={shipTo[key] ?? ''} onChange={e => setShipTo( a => ({...a, [key]: e.target.value}) )} />
          ) )}
        </div>
      </DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={onClose}>Cancel</Button>
        <Button variant='contained' disabled={disabled} onClick={() => onSave( shipTo )}>Save</Button>
      </DialogActions>
    </Dialog>
  )
}
