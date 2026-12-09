'use client'

import { useState, useTransition } from 'react'

import { toast } from 'react-toastify'

import Alert from '@mui/material/Alert'
import Autocomplete from '@mui/material/Autocomplete'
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
import Tab from '@mui/material/Tab'
import Tabs from '@mui/material/Tabs'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import tableStyles from '@core/styles/table.module.css'
import { listQboDocs, readQboDoc, readQboLookups, saveQboDoc } from '@/db/actions/quickbooks'

const TYPES = [
  {type: 'SalesReceipt', label: 'Sales receipts', one: 'sales receipt'},
  {type: 'Invoice', label: 'Invoices', one: 'invoice'},
]

const money = n => Number( n ?? 0 ).toLocaleString( 'en-US', {style: 'currency', currency: 'USD'} )
const today = () => new Date().toLocaleDateString( 'en-CA' )
const yearStart = () => `${new Date().getFullYear()}-01-01`
const blankLine = () => ({itemId: '', itemName: '', description: '', qty: 1, unitPrice: 0})

export default function QuickBooksTest( {connection, outcome} )
{
  const [type, setType] = useState( 'SalesReceipt' )
  const [range, setRange] = useState( {from: yearStart(), to: today()} )
  const [lists, setLists] = useState( {} )
  const [editing, setEditing] = useState( null )
  const [lookups, setLookups] = useState( null )
  const [isLoading, startLoading] = useTransition()

  const typeInfo = TYPES.find( t => t.type === type )
  const list = lists[type]
  const ready = connection.configured && connection.connected

  function load()
  {
    startLoading( async () => {
      try
      {
        const result = await listQboDocs( type, range )

        setLists( l => ({...l, [type]: result}) )
      }
      catch( error )
      {
        toast.error( error.message )
      }
    } )
  }

  function open( id )
  {
    startLoading( async () => {
      try
      {
        const [doc, found] = await Promise.all( [
          id ? readQboDoc( type, id ) : {type, txnDate: today(), lines: [blankLine()], otherLines: []},
          lookups ?? readQboLookups(),
        ] )

        setLookups( found )
        setEditing( doc )
      }
      catch( error )
      {
        toast.error( error.message )
      }
    } )
  }

  function saved( doc )
  {
    setEditing( null )
    setLists( l => {
      const current = l[doc.type]

      if( !current )
        return l

      const exists = current.docs.some( d => d.id === doc.id )

      return {...l, [doc.type]: {...current, docs: exists ? current.docs.map( d => (d.id === doc.id ? doc : d) ) : [doc, ...current.docs]}}
    } )
  }

  return (
    <Card>
      <CardHeader
        title='QuickBooks Online (test)'
        subheader='Load, edit and create sales receipts and invoices in QBO'
        action={<Connection connection={connection} />}
      />
      {outcome && (
        <Alert severity={outcome === 'connected' ? 'success' : 'error'} className='mli-5 mbe-4'>
          {outcome === 'connected' ? `QuickBooks connected${connection.companyName ? ` (${connection.companyName})` : ''}` : `Couldn't connect QuickBooks: ${outcome}`}
        </Alert>
      )}
      {!connection.configured && (
        <Alert severity='info' className='mli-5 mbe-4'>
          Set QBO_CLIENT_ID and QBO_CLIENT_SECRET (from the Intuit Developer portal) in .env, and QBO_ENVIRONMENT to
          &quot;production&quot; once you&apos;re ready to use the real books. It defaults to the sandbox.
        </Alert>
      )}
      {ready && connection.environment === 'production' && (
        <Alert severity='warning' className='mli-5 mbe-4'>
          Connected to the production company: saving here changes the real books.
        </Alert>
      )}
      <Tabs value={type} onChange={( _, value ) => setType( value )} className='mli-5'>
        {TYPES.map( t => <Tab key={t.type} value={t.type} label={t.label} /> )}
      </Tabs>
      <CardContent className='flex flex-wrap items-center gap-4'>
        <TextField size='small' type='date' label='From' value={range.from} onChange={e => setRange( r => ({...r, from: e.target.value}) )} InputLabelProps={{shrink: true}} />
        <TextField size='small' type='date' label='To' value={range.to} onChange={e => setRange( r => ({...r, to: e.target.value}) )} InputLabelProps={{shrink: true}} />
        <Button variant='contained' onClick={load} disabled={!ready || isLoading} startIcon={<i className='ri-download-2-line' />}>
          Load
        </Button>
        <Button variant='outlined' onClick={() => open( null )} disabled={!ready || isLoading} startIcon={<i className='ri-add-line' />}>
          New {typeInfo.one}
        </Button>
        {list?.limited && <Typography variant='body2' color='warning.main'>Showing the latest 200 - narrow the dates to see others</Typography>}
      </CardContent>
      {list && <DocTable type={type} docs={list.docs} onOpen={open} disabled={isLoading} />}
      {editing && (
        <DocEditor
          doc={editing}
          typeInfo={TYPES.find( t => t.type === editing.type )}
          lookups={lookups}
          onClose={() => setEditing( null )}
          onSaved={saved}
        />
      )}
    </Card>
  )
}

// A plain link, not next/link - it's a server redirect out to Intuit.
function Connection( {connection} )
{
  if( !connection.configured )
    return <Chip size='small' variant='tonal' color='secondary' label='QuickBooks: not set up' />

  return (
    <div className='flex items-center gap-2'>
      <Chip size='small' variant='tonal' color={connection.environment === 'production' ? 'error' : 'info'} label={connection.environment} />
      <Chip
        size='small'
        variant='tonal'
        color={connection.connected ? 'success' : 'warning'}
        label={connection.connected ? `QuickBooks: ${connection.companyName ?? 'connected'}` : 'QuickBooks: not connected'}
      />
      <Button size='small' variant='text' href='/api/qbo/connect'>
        {connection.connected ? 'Reconnect' : 'Connect QuickBooks'}
      </Button>
    </div>
  )
}

function DocTable( {type, docs, onOpen, disabled} )
{
  if( !docs.length )
    return <Typography className='pli-5 pbe-5'>Nothing in those dates.</Typography>

  return (
    <div className='overflow-x-auto'>
      <table className={tableStyles.table}>
        <thead>
          <tr>
            <th>Number</th>
            <th>Date</th>
            <th>Customer</th>
            <th>Lines</th>
            <th className='text-end'>Total</th>
            {type === 'Invoice' && <th className='text-end'>Balance</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {docs.map( d => (
            <tr key={d.id}>
              <td>{d.docNumber || <Typography variant='body2' color='text.secondary'>#{d.id}</Typography>}</td>
              <td>{d.txnDate}</td>
              <td>{d.customerName || '—'}</td>
              <td>{d.lines.map( l => l.itemName ).join( ', ' ) || '—'}</td>
              <td className='text-end'>{money( d.total )}</td>
              {type === 'Invoice' && <td className='text-end'>{money( d.balance )}</td>}
              <td className='text-end'>
                <IconButton size='small' onClick={() => onOpen( d.id )} disabled={disabled} aria-label='Edit'>
                  <i className='ri-edit-box-line' />
                </IconButton>
              </td>
            </tr>
          ) )}
        </tbody>
      </table>
    </div>
  )
}

function DocEditor( {doc: initial, typeInfo, lookups, onClose, onSaved} )
{
  const [doc, setDoc] = useState( initial )
  const [isSaving, startSaving] = useTransition()
  const isInvoice = doc.type === 'Invoice'

  const customer = lookups.customers.find( c => c.id === doc.customerId ) ?? (doc.customerId ? {id: doc.customerId, name: doc.customerName} : null)
  const itemTotal = doc.lines.reduce( ( sum, l ) => sum + (Number( l.qty ) || 0) * (Number( l.unitPrice ) || 0), 0 )

  const set = changes => setDoc( d => ({...d, ...changes}) )
  const setLine = ( index, changes ) => setDoc( d => ({...d, lines: d.lines.map( ( l, i ) => (i === index ? {...l, ...changes} : l) )}) )

  function pickItem( index, item )
  {
    setLine( index, item
      ? {itemId: item.id, itemName: item.name, unitPrice: item.unitPrice ?? doc.lines[index].unitPrice, description: doc.lines[index].description || item.description}
      : {itemId: '', itemName: ''} )
  }

  function save()
  {
    startSaving( async () => {
      try
      {
        const result = await saveQboDoc( doc.type, doc )

        toast.success( `${doc.id ? 'Saved' : 'Created'} ${typeInfo.one} ${result.docNumber || `#${result.id}`} in QuickBooks` )
        onSaved( result )
      }
      catch( error )
      {
        toast.error( error.message )
      }
    } )
  }

  return (
    <Dialog open onClose={isSaving ? undefined : onClose} maxWidth='lg' fullWidth>
      <DialogTitle>{doc.id ? `Edit ${typeInfo.one} ${doc.docNumber || `#${doc.id}`}` : `New ${typeInfo.one}`}</DialogTitle>
      <DialogContent className='flex flex-col gap-5'>
        <div className='flex flex-wrap gap-4 pbs-2'>
          <Autocomplete
            className='is-[300px]'
            size='small'
            options={lookups.customers}
            value={customer}
            getOptionLabel={o => o.name}
            isOptionEqualToValue={( a, b ) => a.id === b.id}
            onChange={( _, c ) => set( {customerId: c?.id ?? '', customerName: c?.name ?? ''} )}
            renderInput={params => <TextField {...params} label={isInvoice ? 'Customer' : 'Customer (optional)'} />}
          />
          <TextField size='small' type='date' label='Date' value={doc.txnDate} onChange={e => set( {txnDate: e.target.value} )} InputLabelProps={{shrink: true}} />
          {isInvoice && (
            <TextField size='small' type='date' label='Due' value={doc.dueDate ?? ''} onChange={e => set( {dueDate: e.target.value} )} InputLabelProps={{shrink: true}} />
          )}
          <TextField size='small' label='Number' value={doc.docNumber ?? ''} onChange={e => set( {docNumber: e.target.value} )} helperText={doc.id ? null : 'Leave blank to use QuickBooks numbering'} />
        </div>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <th className='is-[30%]'>Item</th>
              <th>Description</th>
              <th className='is-[90px]'>Qty</th>
              <th className='is-[120px]'>Rate</th>
              <th className='text-end is-[110px]'>Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {doc.lines.map( ( l, i ) => (
              <tr key={i}>
                <td>
                  <Autocomplete
                    size='small'
                    options={lookups.items}
                    value={l.itemId ? lookups.items.find( it => it.id === l.itemId ) ?? {id: l.itemId, name: l.itemName} : null}
                    getOptionLabel={o => o.name}
                    isOptionEqualToValue={( a, b ) => a.id === b.id}
                    onChange={( _, item ) => pickItem( i, item )}
                    renderInput={params => <TextField {...params} placeholder='Item' />}
                  />
                </td>
                <td>
                  <TextField size='small' fullWidth multiline value={l.description} onChange={e => setLine( i, {description: e.target.value} )} />
                </td>
                <td>
                  <TextField size='small' type='number' value={l.qty} onChange={e => setLine( i, {qty: e.target.value} )} />
                </td>
                <td>
                  <TextField size='small' type='number' value={l.unitPrice} onChange={e => setLine( i, {unitPrice: e.target.value} )} />
                </td>
                <td className='text-end'>{money( (Number( l.qty ) || 0) * (Number( l.unitPrice ) || 0) )}</td>
                <td>
                  <IconButton size='small' onClick={() => set( {lines: doc.lines.filter( ( _, j ) => j !== i )} )} aria-label='Remove line'>
                    <i className='ri-delete-bin-7-line' />
                  </IconButton>
                </td>
              </tr>
            ) )}
            {doc.otherLines?.map( ( l, i ) => (
              <tr key={`other-${i}`}>
                <td colSpan={4}>
                  <Typography variant='body2' color='text.secondary'>{l.kind}{l.description ? `: ${l.description}` : ''} (kept as is)</Typography>
                </td>
                <td className='text-end'>{money( l.amount )}</td>
                <td />
              </tr>
            ) )}
          </tbody>
        </table>
        <div className='flex items-center justify-between'>
          <Button size='small' onClick={() => set( {lines: [...doc.lines, blankLine()]} )} startIcon={<i className='ri-add-line' />}>
            Add line
          </Button>
          <Typography>
            Items: <strong>{money( itemTotal )}</strong>
            {doc.id && <> · QuickBooks total (with tax, discounts): <strong>{money( doc.total )}</strong></>}
          </Typography>
        </div>
        <TextField size='small' label='Memo (private note)' multiline value={doc.memo ?? ''} onChange={e => set( {memo: e.target.value} )} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSaving}>Cancel</Button>
        <Button variant='contained' onClick={save} disabled={isSaving}>
          {doc.id ? 'Save to QuickBooks' : 'Create in QuickBooks'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
