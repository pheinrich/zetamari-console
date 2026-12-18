'use client'

import { useEffect, useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Autocomplete from '@mui/material/Autocomplete'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import IconButton from '@mui/material/IconButton'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import { readProductOptions } from '@/db/actions/channelOrder'
import { createProductAlias, deleteProductAlias, readAllProductAliases, updateProductAlias } from '@/db/actions/productAlias'
import { SortHeader, useSort } from '@/components/sortable'
import { useConfirm } from '@/contexts/confirmContext'
import tableStyles from '@core/styles/table.module.css'
import { filterProducts } from '../orders/[id]/OrderLinesTable'

const ALIAS_SORTS = {
  sku: a => a.sku,
  product: a => a.Product?.sku,
}

const NONE = []

// Every Product Alias, whatever channel it came from, edited in place: a
// SKU saves on Enter or leaving the box, a product when it's picked. Rows
// are deleted one at a time, and one is added from the row always at the
// foot. Loaded each time it opens.
export default function AliasesDialog( {open, onClose} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const [aliases, setAliases] = useState( null )   // null until loaded
  const [products, setProducts] = useState( NONE )
  const [failed, setFailed] = useState( false )
  const [addKey, setAddKey] = useState( 0 )   // bumped to reset the add row after each add
  const {sorted, sort, onSort} = useSort( aliases ?? NONE, ALIAS_SORTS )

  useEffect( () => {
    if( !open )
      return

    let current = true

    setAliases( null )
    setFailed( false )
    setAddKey( 0 )

    Promise.all( [readAllProductAliases(), readProductOptions()] )
      .then( ([a, p]) => {
        if( !current )
          return

        setAliases( a )
        setProducts( p )
      } )
      .catch( () => current && setFailed( true ) )

    return () => { current = false }
  }, [open] )

  // Runs a server action, then reports and reloads; resolves whether it worked
  function act( work, success )
  {
    return new Promise( resolve => startTransition( async () => {
      try
      {
        const result = await work()

        if( result.error )
        {
          toast.error( result.error )

          return resolve( false )
        }

        const n = result.matched

        toast.success( n ? `${success} - and matched ${n} line${n === 1 ? '' : 's'} with no product` : success )
        setAliases( await readAllProductAliases() )
        resolve( true )
        router.refresh()
      }
      catch
      {
        toast.error( 'Something went wrong - reopen the list to see what was saved' )
        resolve( false )
      }
    } ) )
  }

  async function add( sku, product )
  {
    if( await act( () => createProductAlias( {sku, productId: product.id} ), `Added ${sku}` ) )
      setAddKey( k => k + 1 )
  }

  async function remove( alias )
  {
    if( !await confirm( `Delete alias ${alias.sku}? Lines it already matched keep their product.`, {confirmText: 'Delete', destructive: true} ) )
      return

    act( () => deleteProductAlias( alias.id ), `Deleted ${alias.sku}` )
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth='md' fullWidth closeAfterTransition={false}>
      <DialogTitle>SKU Aliases</DialogTitle>
      <DialogContent className='flex flex-col gap-4'>
        <Typography color='text.secondary'>
          Other SKUs that channel orders use for our products. Changes apply to new orders and to unmatched lines on orders that weren&apos;t dismissed.
        </Typography>
        {failed && <Typography color='error'>Couldn&apos;t load the aliases. Close this and try again.</Typography>}
        {!failed && !aliases && <Typography color='text.secondary'>Loading...</Typography>}
        {aliases && (
          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <SortHeader id='sku' sort={sort} onSort={onSort}>Alias</SortHeader>
                  <SortHeader id='product' sort={sort} onSort={onSort}>Product</SortHeader>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!aliases.length && (
                  <tr><td colSpan={3} className='text-center'>No aliases yet</td></tr>
                )}
                {sorted.map( alias => (
                  <AliasRow
                    key={alias.id}
                    alias={alias}
                    products={products}
                    disabled={isPending}
                    onSave={fields => act( () => updateProductAlias( alias.id, fields ), `Saved ${fields.sku ?? alias.sku}` )}
                    onRemove={() => remove( alias )}
                  />
                ) )}
                <AddAliasRow key={`add-${addKey}`} products={products} disabled={isPending} autoFocus={addKey > 0} onAdd={add} />
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
      <DialogActions>
        <Button color='secondary' onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  )
}

function ProductField( {placeholder, ...props} )
{
  return (
    <Autocomplete
      size='small'
      filterOptions={filterProducts}
      getOptionLabel={p => `${p.sku} - ${p.name}`}
      getOptionKey={p => p.id}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      renderOption={({key, ...optionProps}, p) => (
        <li key={key} {...optionProps}>
          <div className='flex flex-col'>
            <span>{p.name}{p.status === 'hidden' && <Chip size='small' variant='tonal' label='hidden' className='mis-2' />}</span>
            <small className='text-textSecondary'>{p.sku}</small>
          </div>
        </li>
      )}
      renderInput={params => (
        <TextField
          {...params}
          placeholder={placeholder}
          slotProps={{htmlInput: {...params.inputProps, 'aria-label': 'Product'}}}
        />
      )}
      {...props}
    />
  )
}

// Holds what's typed or picked until it's saved; goes back to what was
// saved on Escape, when left blank, or when saving fails.
function AliasRow( {alias, products, disabled, onSave, onRemove} )
{
  const [sku, setSku] = useState( alias.sku )
  const [product, setProduct] = useState( alias.Product )

  useEffect( () => setSku( alias.sku ), [alias.sku] )

  async function commitSku()
  {
    const typed = sku.trim()

    if( !typed || typed === alias.sku )
      return setSku( alias.sku )

    setSku( typed )

    if( !await onSave( {sku: typed} ) )
      setSku( alias.sku )
  }

  async function pick( value )
  {
    if( value.id === product?.id )
      return

    setProduct( value )

    if( !await onSave( {productId: value.id} ) )
      setProduct( alias.Product )
  }

  return (
    <tr>
      <td className='min-is-[220px]'>
        <TextField
          size='small'
          fullWidth
          value={sku}
          onChange={e => setSku( e.target.value )}
          onBlur={commitSku}
          onKeyDown={e => {
            if( e.key === 'Enter' )
              e.target.blur()
            else if( e.key === 'Escape' && sku !== alias.sku )
            {
              e.stopPropagation()   // undo the edit, not close the dialog
              setSku( alias.sku )
            }
          }}
          slotProps={{htmlInput: {maxLength: 255, 'aria-label': 'Alias'}}}
        />
      </td>
      <td className='min-is-[320px] is-full'>
        <ProductField
          disableClearable
          options={products}
          value={product}
          disabled={disabled}
          onChange={(e, value) => pick( value )}
        />
      </td>
      <td>
        <Tooltip title='Delete alias'>
          <span>
            <IconButton size='small' disabled={disabled} onClick={onRemove} aria-label={`Delete alias ${alias.sku}`}>
              <i className='ri-delete-bin-7-line text-[22px] text-textSecondary' />
            </IconButton>
          </span>
        </Tooltip>
      </td>
    </tr>
  )
}

// Always at the foot of the table. Cleared after each add (by its parent
// remounting it), and focused again then so several can be added in a
// row - but not when the dialog opens.
function AddAliasRow( {products, disabled, autoFocus, onAdd} )
{
  const [sku, setSku] = useState( '' )
  const [product, setProduct] = useState( null )
  const valid = sku.trim() && product

  return (
    <tr>
      <td className='min-is-[220px]'>
        <TextField
          size='small'
          fullWidth
          autoFocus={autoFocus}
          value={sku}
          placeholder='Add an alias'
          onChange={e => setSku( e.target.value )}
          onKeyDown={e => e.key === 'Enter' && valid && !disabled && onAdd( sku.trim(), product )}
          slotProps={{htmlInput: {maxLength: 255, 'aria-label': 'New alias'}}}
        />
      </td>
      <td className='min-is-[320px] is-full'>
        <ProductField
          openOnFocus
          options={products}
          value={product}
          placeholder='Search SKU or name'
          onChange={(e, value) => setProduct( value )}
        />
      </td>
      <td>
        <Button size='small' variant='contained' disabled={disabled || !valid} onClick={() => onAdd( sku.trim(), product )}>Add</Button>
      </td>
    </tr>
  )
}
