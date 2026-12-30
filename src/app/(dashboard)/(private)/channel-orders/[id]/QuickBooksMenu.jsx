'use client'

import { useRef, useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import ButtonGroup from '@mui/material/ButtonGroup'
import Divider from '@mui/material/Divider'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import ListSubheader from '@mui/material/ListSubheader'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'

import { unlinkQboDoc } from '@/db/actions/quickbooks'
import { useConfirm } from '@/contexts/confirmContext'
import LinkQboDocDialog from './LinkQboDocDialog'
import { QBO_LABELS, useCheckQuickBooks } from './QboDocButtons'

const nameOf = doc => `${QBO_LABELS[doc.type]} ${doc.docNumber}`

// Everything about QuickBooks on an Order's or Channel Order's page, in one
// button. With a document linked, the button opens it (what was billed,
// before the estimate it came from) and its arrow has the rest: other
// documents, starting or linking one, looking for an estimate's invoice,
// and unlinking.
//
// `sales`: [{key, name, target, docs, start}] - `name` heads its part of
// the menu when there are several; `target` is what a document would be
// linked to (libs/quickbooksLinks.js), if one can be; `docs` as
// qboDocsView() gives them, and `start` {type, run}, if one can be started.
// `check` is the page's server action, when an invoice could still turn up.
export default function QuickBooksMenu( {sales, check = null, disabled = false} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const anchor = useRef( null )
  const [open, setOpen] = useState( false )
  const [linking, setLinking] = useState( null )   // a target
  const [isUnlinking, startTransition] = useTransition()
  const [isChecking, runCheck] = useCheckQuickBooks( check )
  const isPending = disabled || isUnlinking || isChecking

  const shown = sales.filter( s => s.docs.length || s.start || s.target )

  if( !shown.length )
    return null

  // With several sales there's no telling which one's to open
  const main = shown.length === 1 ? shown[0].docs[0] : null

  // Closes the menu, then does it
  const choose = run => () => {
    setOpen( false )
    run()
  }

  async function unlink( doc )
  {
    const message = doc.linkedByHand
      ? `Unlink QuickBooks ${nameOf( doc )}? It stays in QuickBooks.`
      : `Unlink QuickBooks ${nameOf( doc )}? This only works once it's been deleted or voided in QuickBooks${doc.type === 'Invoice' ? ', along with any payment the console recorded' : ''}.`

    if( !await confirm( message, {confirmText: 'Unlink'} ) )
      return

    startTransition( async () => {
      const result = await unlinkQboDoc( doc.id ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( `Unlinked QuickBooks ${nameOf( doc )}` )

      // Its direct sale went too: that may be the page we're on
      if( result.orderId )
        router.push( `/orders/${result.orderId}` )

      router.refresh()
    } )
  }

  const item = (key, icon, text, props) => (
    <MenuItem key={key} disabled={isPending} {...props}>
      <ListItemIcon><i className={icon} /></ListItemIcon>
      <ListItemText>{text}</ListItemText>
    </MenuItem>
  )

  const items = shown.flatMap( (sale, i) => [
    i > 0 && <Divider key={`${sale.key}-divider`} />,
    shown.length > 1 && <ListSubheader key={`${sale.key}-name`}>{sale.name}</ListSubheader>,
    ...sale.docs.map( doc => item( `open${doc.id}`, 'ri-external-link-line', `Open ${nameOf( doc )}`, {component: 'a', href: doc.url, target: '_blank', rel: 'noopener noreferrer', disabled: false, onClick: () => setOpen( false )} ) ),
    sale.start && item( `${sale.key}-start`, 'ri-add-line', `Start ${QBO_LABELS[sale.start.type]}`, {onClick: choose( sale.start.run )} ),
    sale.target && item( `${sale.key}-link`, 'ri-links-line', sale.docs.length ? 'Link another...' : 'Link existing...', {onClick: choose( () => setLinking( sale.target ) )} ),
    ...sale.docs.filter( doc => doc.canUnlink ).map( doc => item( `unlink${doc.id}`, 'ri-link-unlink-m', `Unlink ${nameOf( doc )}...`, {onClick: choose( () => unlink( doc ) )} ) ),
  ] ).filter( Boolean )

  if( check )
    items.push( <Divider key='check-divider' />, item( 'check', 'ri-refresh-line', 'Check for an invoice', {onClick: choose( runCheck )} ) )

  const menuProps = {'aria-haspopup': 'menu', 'aria-expanded': open, onClick: () => setOpen( true )}

  return (
    <>
      {main ? (
        <ButtonGroup variant='outlined' ref={anchor}>
          <Button component='a' href={main.url} target='_blank' rel='noopener noreferrer' startIcon={<i className='ri-book-2-line' />}>
            QuickBooks {nameOf( main )}
          </Button>
          <Button {...menuProps} size='small' disabled={isPending} aria-label='More QuickBooks options'>
            <i className='ri-arrow-down-s-line' />
          </Button>
        </ButtonGroup>
      ) : (
        <Button {...menuProps} ref={anchor} variant='outlined' disabled={isPending} startIcon={<i className='ri-book-2-line' />} endIcon={<i className='ri-arrow-down-s-line' />}>
          {isChecking ? 'Checking...' : 'QuickBooks'}
        </Button>
      )}
      <Menu open={open} anchorEl={() => anchor.current} onClose={() => setOpen( false )} anchorOrigin={{vertical: 'bottom', horizontal: 'right'}} transformOrigin={{vertical: 'top', horizontal: 'right'}}>
        {items}
      </Menu>
      {linking && (
        <LinkQboDocDialog
          target={linking}
          onClose={() => setLinking( null )}
          onLinked={() => {
            setLinking( null )
            router.refresh()
          }}
        />
      )}
    </>
  )
}
