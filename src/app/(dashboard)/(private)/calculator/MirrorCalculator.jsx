'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'

import NextLink from 'next/link'
import { useRouter } from 'next/navigation'

import { useDispatch, useSelector } from 'react-redux'
import { toast } from 'react-toastify'

import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import Dialog from '@mui/material/Dialog'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Divider from '@mui/material/Divider'
import IconButton from '@mui/material/IconButton'
import ListItemIcon from '@mui/material/ListItemIcon'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'

import { build } from '@/libs/mirror'

import { setVisualizerSnapshot } from '@/redux-store/slices/visualizer'

import { DEFAULT_SETTINGS } from './mirrorSettings'
import { resolveSubstrateInfo } from './resolveSubstrateInfo'
import { encodeEntry, encodeEntryList, encodeFlagSet, encodeHiddenTabs } from './urlCodec'
import { TABS, PRICING_COLUMNS, presetInclude } from './configurationCost'
import CopyFromMenu from './CopyFromMenu'
import NewShapeMenu from './NewShapeMenu'
import EditableLabel from './EditableLabel'
import ParamsPanel from './ParamsPanel'
import MirrorView from './MirrorView'
import MirrorToolbar from './MirrorToolbar'
import StatsSummary from './StatsSummary'
import LightboxBar from './LightboxBar'
import { restoreNotes } from './restoreNotes'
import CreateProposalDialog from './CreateProposalDialog'
import ViewSettingsDialog from './ViewSettingsDialog'
import { useConfirm } from '@/contexts/confirmContext'
import { updateProposalPieces } from '@/db/actions/proposal'

const TAB_KEYS = TABS.map( t => t.key )
const PRICING_COLUMN_KEYS = PRICING_COLUMNS.map( c => c.key )

const MAIN_PREVIEW_SIZE = 460

function settingsEqual( a, b )
{
  return a.showBack === b.showBack && a.showDims === b.showDims && a.showGlass === b.showGlass && a.zoom === b.zoom
}

// Builds a query string via URLSearchParams (correct percent-encoding
// for the ':'/','-delimited entry format) for the print-report pages.
function reportHref( pathname, params )
{
  return `${pathname}?${new URLSearchParams( params ).toString()}`
}

// The calculator: one working panel (editable label, live preview,
// dimensions, stats) plus a lightbox of saved snapshots along the bottom
// of the screen (LightboxBar). Replaces the earlier side-by-side
// multi-panel board - comparison now happens by clicking between saved
// thumbnails rather than viewing many panels at once.
//
// `initialState` comes from urlCodec's decodeInitialState(): {current,
// gallery, pinned}, already fully resolved (contour ids + label, not a
// productId) from whichever of the current/legacy query params was
// present - this component no longer resolves anything against a
// product at mount time; "Copy From..." (below) is the only place a
// product's stored values get pulled in, and only as a one-shot copy.
//
// `fromExplicitLink` (see page.jsx) is true whenever the URL actually
// named a shape - a bookmark, a shared link, or a product's "Open in
// Visualizer" button - in which case the working panel (`current`) always
// comes from the URL rather than whatever was last open in this tab, read
// from Redux (visualizer.js, sessionStorage-backed).
//
// `galleryFromExplicitLink` is the same idea applied to the lightbox
// gallery specifically, but it's *not* simply equal to `fromExplicitLink`:
// the legacy ?productId= link (the "Open in Visualizer" button) is
// explicit about `current` but structurally can't carry a gallery at all,
// so treating it as an explicit "empty gallery" would wipe out this tab's
// saved prototypes every time someone opens a product that way. So
// `current` and `gallery`/`pinned` are resolved independently: `current`
// falls back to Redux only when there's no explicit link whatsoever (a
// bare nav click), while `gallery`/`pinned` fall back to Redux whenever
// the incoming link's format wasn't actually capable of specifying one
// (bare nav *or* a bare ?productId= link) - see page.jsx for exactly which
// link formats set each flag.
//
// `proposal` ({id, title, entries}) is the Proposal whose pieces the lightbox
// was opened with (?proposal=), which it can then be saved back to.
// `selectFirst` when it's just been opened, as its first piece is showing.
export default function MirrorCalculator( {initialState, contours, substrateProducts, products, shapeTypes, shopSettings, costFactors, fromExplicitLink, galleryFromExplicitLink, proposal = null, selectFirst = false} )
{
  const dispatch = useDispatch()
  const confirm = useConfirm()
  const storedSnapshot = useSelector( state => state.visualizerReducer.snapshot )

  const [startPieces] = useState( () => restoreNotes( {
    current: (fromExplicitLink || !storedSnapshot) ? initialState.current : storedSnapshot.current,
    gallery: (galleryFromExplicitLink || !storedSnapshot) ? initialState.gallery : storedSnapshot.gallery,
  }, storedSnapshot, proposal?.entries ) )

  const startState = {
    ...startPieces,
    pinned: (galleryFromExplicitLink || !storedSnapshot) ? initialState.pinned : storedSnapshot.pinned,
    tabVisible: (galleryFromExplicitLink || !storedSnapshot) ? initialState.tabVisible : storedSnapshot.tabVisible,
    pricingColumnVisible: (galleryFromExplicitLink || !storedSnapshot) ? initialState.pricingColumnVisible : storedSnapshot.pricingColumnVisible,
  }

  const [substrateInfo, setSubstrateInfoState] = useState( () => ({
    outsideId: startState.current.outsideId,
    insideId: startState.current.insideId,
    rabbetId: startState.current.rabbetId,
    width: startState.current.width,
    height: startState.current.height,
    border: startState.current.border,
  }) )

  const [label, setLabel] = useState( startState.current.label ?? '' )
  const [settings, setSettings] = useState( startState.current.settings ?? DEFAULT_SETTINGS )
  const [pinned, setPinned] = useState( startState.pinned ?? false )

  // StatsSummary's Pricing/Weight tab state - Include checkboxes, the
  // preset dropdown, and this-row's-worth-of-what-if overrides for each
  // tab's Quantity/COGS/Wholesale/Retail cells (per the 2026-08-19
  // persistence revision). Lifted here, alongside substrateInfo/label/
  // settings, so each lightbox entry can carry its own snapshot of it
  // (see loadEntry/handleAddToLightbox/updateSelectedEntry below) instead
  // of resetting every time the working panel's shape changes or the tab
  // gets navigated away from and back.
  const [preset, setPreset] = useState( startState.current.preset ?? 'all' )
  const [include, setInclude] = useState( () => startState.current.include ?? presetInclude( 'all' ) )
  const [pricingOverrides, setPricingOverridesState] = useState( () => startState.current.pricingOverrides ?? {} )
  const [weightOverrides, setWeightOverridesState] = useState( () => startState.current.weightOverrides ?? {} )

  // What's said about the piece on a Proposal (rich text, see utils/
  // richText.js). `notesKey` changes when the Notes tab is to show another
  // text than the one being typed.
  const [notes, setNotesState] = useState( startState.current.notes ?? null )
  const [notesKey, setNotesKey] = useState( 0 )

  const [gallery, setGallery] = useState( () => startState.gallery.map( (e, i) => ({...e, id: `g-${i}`}) ) )
  const nextGalleryIdRef = useRef( startState.gallery.length )
  const [selectedId, setSelectedId] = useState( selectFirst ? 'g-0' : null )

  const router = useRouter()
  const [creatingProposal, setCreatingProposal] = useState( false )
  const [isSavingProposal, startSavingProposal] = useTransition()

  const [viewSettingsOpen, setViewSettingsOpen] = useState( false )
  const [menuAnchor, setMenuAnchor] = useState( null )

  // StatsSummary's tab/Pricing-column visibility - controlled from here
  // rather than local to StatsSummary, since the 2026-08-03 revision
  // merged its own standalone kebab menu into this pre-existing one (see
  // the Menu below). Tab *order* stays local state inside StatsSummary
  // itself (a drag gesture on the tab strip, not a menu control). Unlike
  // Include/overrides above these are global to the whole Visualizer tab,
  // not per-shape, so (per the 2026-08-19 revision) they persist alongside
  // `pinned` rather than inside every lightbox entry - see the sync effect
  // below and urlCodec's encodeFlagSet/decodeFlagSet.
  const [tabVisible, setTabVisible] = useState( () => ({...Object.fromEntries( TABS.map( t => [t.key, true] ) ), ...startState.tabVisible}) )

  const [pricingColumnVisible, setPricingColumnVisible] = useState(
    () => startState.pricingColumnVisible ?? {cogs: true, wholesale: true, retail: true}
  )

  // Print reports render in an in-page Dialog with the report page
  // loaded into an iframe, rather than a separate tab/window. Safari has
  // a cross-tab bug where, with this calculator still open in its own
  // tab, printing a report opened via window.open() (even with
  // noopener) can navigate the report tab back to the calculator's own
  // URL instead of printing - closing the calculator tab first reliably
  // avoided it, confirming it's specifically about the two tabs
  // coexisting. An iframe keeps everything in one tab/window/history
  // stack, so there's no second browsing context for Safari to get
  // confused about; calling window.print() from a script running inside
  // the iframe (as the report page's own Print button already does)
  // prints that iframe's document, not the whole calculator page.
  const [printReportUrl, setPrintReportUrl] = useState( null )

  const imageRef = useRef( null )

  // Dimensions edits live-update the selected lightbox entry (if any)
  // rather than clearing the selection - adjusting a saved prototype's
  // size/border is treated as refining that same entry, not starting a
  // new one.
  function setSubstrateInfo( next )
  {
    setSubstrateInfoState( next )
    if( selectedId )
      updateSelectedEntry( {width: next.width, height: next.height, border: next.border} )
  }

  // Renaming the label live-updates the selected entry too, same as any
  // other working-panel edit.
  function setEntryLabel( next )
  {
    setLabel( next )
    if( selectedId )
      updateSelectedEntry( {label: next} )
  }

  // Like the overrides, a piece's own: never kept by pinning
  function handleNotesChange( next )
  {
    setNotesState( next )
    if( selectedId )
      updateSelectedEntry( {notes: next} )
  }

  function showNotes( next )
  {
    setNotesState( next ?? null )
    setNotesKey( key => key + 1 )
  }

  // Settings/zoom edits also live-update the selected entry - unless
  // pinned, in which case pinning has explicitly decoupled the working
  // panel's settings from any one entry, so they shouldn't get written
  // back into it.
  function handleSettingsChange( next )
  {
    setSettings( next )
    if( !pinned && selectedId )
      updateSelectedEntry( {settings: next} )
  }

  function updateSelectedEntry( patch )
  {
    setGallery( prev => prev.map( e => (e.id === selectedId ? {...e, ...patch} : e) ) )
  }

  // Include/preset edits live-update the selected entry the same way
  // settings do - pin-gated for the same reason (pinning is the escape
  // hatch for "keep looking at this no matter which entry I click").
  function handleIncludeChange( key, checked )
  {
    const next = {...include, [key]: checked}

    setInclude( next )
    if( !pinned && selectedId )
      updateSelectedEntry( {include: next} )
  }

  function handlePresetChange( nextPreset )
  {
    const nextInclude = presetInclude( nextPreset )

    setPreset( nextPreset )
    setInclude( nextInclude )
    if( !pinned && selectedId )
      updateSelectedEntry( {preset: nextPreset, include: nextInclude} )
  }

  // Pricing/Weight tab overrides, unlike Include/preset above, are NEVER
  // pin-gated - per the 2026-08-19 revision they're deliberately entry-
  // specific always, not something pinning can carry across a lightbox
  // selection change the way view settings/Include can.
  function handlePricingOverrideCommit( key, override )
  {
    const next = {...pricingOverrides, [key]: override}

    setPricingOverridesState( next )
    if( selectedId )
      updateSelectedEntry( {pricingOverrides: next} )
  }

  function handlePricingOverrideRevert( key )
  {
    const next = {...pricingOverrides}

    delete next[key]
    setPricingOverridesState( next )
    if( selectedId )
      updateSelectedEntry( {pricingOverrides: next} )
  }

  function handleWeightOverrideCommit( key, override )
  {
    const next = {...weightOverrides, [key]: override}

    setWeightOverridesState( next )
    if( selectedId )
      updateSelectedEntry( {weightOverrides: next} )
  }

  function handleWeightOverrideRevert( key )
  {
    const next = {...weightOverrides}

    delete next[key]
    setWeightOverridesState( next )
    if( selectedId )
      updateSelectedEntry( {weightOverrides: next} )
  }

  // Loads a lightbox entry into the working panel. Shape/dimensions/label
  // always come from the entry; view settings (toggles/zoom) and Include/
  // preset only come from the entry when settings aren't pinned - pinning
  // is exactly the escape hatch for "keep looking at these settings no
  // matter which entry I click". Pricing/Weight overrides, per the
  // 2026-08-19 revision, are never pin-gated - they always follow the
  // entry being loaded, defaulting to "no overrides" for one that's never
  // had any set.
  function loadEntry( entry )
  {
    setSubstrateInfoState( {
      outsideId: entry.outsideId,
      insideId: entry.insideId,
      rabbetId: entry.rabbetId,
      width: entry.width,
      height: entry.height,
      border: entry.border,
    } )
    setLabel( entry.label ?? '' )

    if( !pinned )
    {
      setSettings( entry.settings ?? DEFAULT_SETTINGS )
      setPreset( entry.preset ?? 'all' )
      setInclude( entry.include ?? presetInclude( 'all' ) )
    }

    setPricingOverridesState( entry.pricingOverrides ?? {} )
    setWeightOverridesState( entry.weightOverrides ?? {} )
    showNotes( entry.notes )
    setSelectedId( entry.id )
  }

  function removeFromLightbox( id )
  {
    setGallery( prev => prev.filter( e => e.id !== id ) )
    setSelectedId( prev => (prev === id ? null : prev) )
  }

  async function clearLightbox()
  {
    if( 0 === gallery.length )
      return
    if( !await confirm( `Remove all ${gallery.length} saved prototype${1 === gallery.length ? '' : 's'} from the lightbox? This can't be undone.`, {confirmText: 'Remove All', destructive: true} ) )
      return

    setGallery( [] )
    setSelectedId( null )
  }

  async function saveToProposal()
  {
    if( !await confirm( `Replace the pieces of "${proposal.title}" with this lightbox, at today's costs? Anyone who has its link will see the change.`, {confirmText: 'Update'} ) )
      return

    startSavingProposal( async () => {
      const result = await updateProposalPieces( proposal.id, gallery ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Proposal updated' )
      router.push( `/proposals/${proposal.id}` )
    } )
  }

  function reorderGallery( fromId, toId )
  {
    setGallery( prev => {
      if( !fromId || fromId === toId )
        return prev

      const from = prev.findIndex( e => e.id === fromId )
      const to = prev.findIndex( e => e.id === toId )

      if( -1 === from || -1 === to )
        return prev

      const next = [...prev]
      const [moved] = next.splice( from, 1 )

      next.splice( to, 0, moved )

      return next
    })
  }

  // Resets the working panel to a blank shape and clears the label/
  // selection - the "start fresh" action the old Prototype dropdown's
  // "— Blank Shape —" option used to provide. Doesn't touch settings
  // (view toggles/zoom), matching that same old behavior. Include/preset/
  // overrides DO reset (per the 2026-08-19 revision) - a blank shape
  // starts with a clean slate on the Pricing/Weight tabs too.
  function handleNew()
  {
    setSubstrateInfoState( resolveSubstrateInfo( {}, null, contours ) )
    setLabel( '' )
    setSelectedId( null )
    setPreset( 'all' )
    setInclude( presetInclude( 'all' ) )
    setPricingOverridesState( {} )
    setWeightOverridesState( {} )
    showNotes( null )
  }

  // NewShapeMenu's "New" dropdown - `shapeType` is a basic ShapeType row
  // (Chapel Arch/Circle/Gothic Arch/Oval/Rectangle/Square/Vesica Piscis),
  // or `null` for its "Blank Shape" item, which behaves exactly like the
  // old plain New button (handleNew() above). Picking an actual shape
  // seeds typical dimensions/border for it from that family's
  // designated prototype Wooden Base product (shapeType.
  // prototypeWoodenBaseId - see the "Set as Prototype" button on
  // WoodenBaseInfoView.jsx and the
  // 20260727000000-shape-type-prototype.js migration), so a brand new
  // piece starts from realistic, shop-chosen values instead of the
  // generic 6x6/1 blank default - falling back to that default (with
  // that family's first Contour) if no prototype has been designated
  // yet. Only the outside contour/dimensions carry over, not inside/
  // rabbet - this is "New," not "Copy From a specific product," so it
  // starts without any cutout already assumed.
  function handleNewShape( shapeType )
  {
    if( !shapeType )
    {
      handleNew()

      return
    }

    const prototype = substrateProducts.find( p => p.id === shapeType.prototypeWoodenBaseId )

    const next = prototype
      ? {
        outsideId: prototype.woodenBaseInfo.outsideId,
        insideId: undefined,
        rabbetId: undefined,
        width: prototype.woodenBaseInfo.width,
        height: prototype.woodenBaseInfo.height,
        border: prototype.woodenBaseInfo.border,
      }
      : {
        outsideId: contours.filter( c => c.shape?.key === shapeType.key ).sort( (a, b) => a.id - b.id )[0]?.id,
        insideId: undefined,
        rabbetId: undefined,
        width: 6,
        height: 6,
        border: 1,
      }

    setSubstrateInfoState( next )
    setLabel( '' )
    setSelectedId( null )
    setPreset( 'all' )
    setInclude( presetInclude( 'all' ) )
    setPricingOverridesState( {} )
    setWeightOverridesState( {} )
    showNotes( null )
  }

  function handleAddToLightbox()
  {
    const id = `g-${nextGalleryIdRef.current}`

    nextGalleryIdRef.current += 1

    const entry = {
      id,
      label: label || 'Blank Shape',
      outsideId: substrateInfo.outsideId,
      insideId: substrateInfo.insideId,
      rabbetId: substrateInfo.rabbetId,
      width: substrateInfo.width,
      height: substrateInfo.height,
      border: substrateInfo.border,
      settings,
      preset,
      include,
      pricingOverrides,
      weightOverrides,
      notes,
    }

    setGallery( prev => [...prev, entry] )
    setSelectedId( id )
  }

  // "Copy From..." replaces both the old Prototype dropdown and the
  // Revert-to-Prototype-Dimensions menu item: picking a product always
  // initializes dimensions/contours/label fresh from it, live-updating
  // the selected entry the same way any other working-panel edit does -
  // so re-picking the same product later is how you "revert" after
  // drifting from it, without keeping any ongoing live link to maintain.
  // `label` (dimensions + shape family, e.g. '30"x33" Leaf') is computed
  // by CopyFromMenu itself, not derived from product.name here - the
  // menu's Base (Variant) parsing that the family name depends on lives
  // there.
  function handleCopyFrom( product, label )
  {
    const next = resolveSubstrateInfo( {}, product, contours )

    setSubstrateInfoState( next )
    setLabel( label )

    if( selectedId )
    {
      updateSelectedEntry( {
        outsideId: next.outsideId,
        insideId: next.insideId,
        rabbetId: next.rabbetId,
        width: next.width,
        height: next.height,
        border: next.border,
        label,
      } )
    }
  }

  function handleTogglePinned()
  {
    const nextPinned = !pinned

    // Unpinning hands control of the view settings back to whichever
    // entry is selected. Without this, the display would keep showing
    // the (no-longer-pinned) override until the next thumbnail click,
    // silently pretending to be unpinned while still looking pinned.
    if( !nextPinned && selectedId )
    {
      const entry = gallery.find( e => e.id === selectedId )

      if( entry?.settings && !settingsEqual( entry.settings, settings ) )
        setSettings( entry.settings )
    }

    setPinned( nextPinned )
    setMenuAnchor( null )
  }

  const outsideContour = contours.find( c => c.id === substrateInfo.outsideId )
  const insideContour = contours.find( c => c.id === substrateInfo.insideId )
  const rabbetContour = contours.find( c => c.id === substrateInfo.rabbetId )

  const mirror = useMemo( () => {
    if( !outsideContour || (!outsideContour.svgData && !outsideContour.shape?.key) )
      return undefined
    if( !substrateInfo.width || !substrateInfo.height )
      return undefined

    try
    {
      return build(
        Number( substrateInfo.width ),
        Number( substrateInfo.height ),
        Number( substrateInfo.border ) || 0,
        outsideContour.shape?.key,
        outsideContour.svgData,
        insideContour?.svgData,
        rabbetContour?.svgData,
      )
    }
    catch( err )
    {
      return undefined
    }
  }, [substrateInfo, outsideContour, insideContour, rabbetContour] )

  // Keeps the working panel + gallery + pinned flag in sync with the URL
  // (for bookmarking/sharing) and with Redux (for the "clicked away via
  // the nav, and back" fallback - see the component doc comment above
  // and visualizer.js). Uses the raw History API rather than
  // router.replace() deliberately - the latter would re-run this page's
  // Server Component and, since it's keyed on the search params (see
  // page.jsx), remount this whole component on every edit.
  //
  // Debounced: MirrorToolbar's zoom Slider uses onChange (fires on every
  // tick of a drag, not just on release), and when a lightbox entry is
  // selected each tick also patches `gallery` via handleSettingsChange.
  // Calling replaceState() synchronously on every tick blew past the
  // browser's ~100-calls-per-10-seconds throttle ("Attempt to use
  // history.replaceState() more than 100 times per 10 seconds"). Waiting
  // for a short pause in changes keeps both the URL and the Redux
  // snapshot synced without firing on every drag tick.
  //
  // pendingSyncRef holds the latest not-yet-fired sync so the true-unmount
  // effect below can flush it immediately - otherwise navigating away
  // within 300ms of the last edit (e.g. a quick dimension tweak followed
  // right away by clicking another nav item) would cancel that pending
  // write and silently lose it, since a plain clearTimeout() on unmount
  // just drops it.
  const pendingSyncRef = useRef( null )

  useEffect( () => {
    function sync()
    {
      const url = new URL( window.location.href )
      const current = {...substrateInfo, label, settings, preset, include, pricingOverrides, weightOverrides, notes}

      url.searchParams.delete( 'productId' )
      url.searchParams.delete( 'panels' )
      url.searchParams.set( 'current', encodeEntry( current ) )

      const galleryEncoded = encodeEntryList( gallery )

      if( galleryEncoded )
        url.searchParams.set( 'gallery', galleryEncoded )
      else
        url.searchParams.delete( 'gallery' )

      if( pinned )
        url.searchParams.set( 'pinned', '1' )
      else
        url.searchParams.delete( 'pinned' )

      url.searchParams.delete( 'tabVisible' )
      url.searchParams.set( 'tabsHidden', encodeHiddenTabs( tabVisible ) )
      url.searchParams.set( 'pricingColumns', encodeFlagSet( pricingColumnVisible, PRICING_COLUMN_KEYS ) )

      window.history.replaceState( null, '', url.toString() )

      dispatch( setVisualizerSnapshot( {
        current,
        gallery: gallery.map( ({id, ...rest}) => rest ),
        pinned,
        tabVisible,
        pricingColumnVisible,
      } ) )
    }

    pendingSyncRef.current = sync

    const timeoutId = setTimeout( () => {
      sync()
      pendingSyncRef.current = null
    }, 300 )

    return () => clearTimeout( timeoutId )
  }, [
    substrateInfo, label, settings, preset, include, pricingOverrides, weightOverrides, notes,
    gallery, pinned, tabVisible, pricingColumnVisible, dispatch,
  ] )

  // True-unmount-only flush (empty deps, so this cleanup never runs on a
  // mere dependency change - only when the component actually goes away,
  // e.g. navigating to another page) - see pendingSyncRef above.
  useEffect( () => {
    return () => {
      if( pendingSyncRef.current )
        pendingSyncRef.current()
    }
  }, [] )

  if( 0 === contours.length )
  {
    return (
      <Card>
        <CardContent>
          <Typography>
            No contours exist yet. <NextLink href='/contours/new'>Create one</NextLink> (a basic circle/oval/
            rectangle/etc is enough to get started) before using the Visualizer.
          </Typography>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader
        title={<EditableLabel value={label} onChange={setEntryLabel} />}
        action={
          <Stack direction='row' spacing={2}>
            <NewShapeMenu shapeTypes={shapeTypes} contours={contours} onSelect={handleNewShape} />
            <CopyFromMenu substrateProducts={substrateProducts} onSelect={handleCopyFrom} />
            <Button
              variant='outlined'
              size='small'
              onClick={handleAddToLightbox}
              disabled={!mirror}
              startIcon={<i className='ri-gallery-line' />}
            >
              Add to Lightbox
            </Button>
            <IconButton onClick={evt => setMenuAnchor( evt.currentTarget )}>
              <i className='ri-more-2-fill' />
            </IconButton>
            <Menu anchorEl={menuAnchor} open={Boolean( menuAnchor )} onClose={() => setMenuAnchor( null )}>
              <MenuItem
                onClick={() => {
                  setPrintReportUrl( reportHref( '/calculator/report', {current: encodeEntry( {...substrateInfo, label, settings} )} ) )
                  setMenuAnchor( null )
                }}
                disabled={!mirror}
              >
                <ListItemIcon><i className='ri-printer-line' /></ListItemIcon>
                <ListItemText>Print Report</ListItemText>
              </MenuItem>
              <Divider />
              <MenuItem
                onClick={() => {
                  setViewSettingsOpen( true )
                  setMenuAnchor( null )
                }}
              >
                <ListItemIcon><i className='ri-settings-3-line' /></ListItemIcon>
                <ListItemText>View Settings...</ListItemText>
              </MenuItem>
            </Menu>
          </Stack>
        }
      />
      <CardContent className='flex flex-col gap-6'>
        {!mirror ? (
          <Typography>Loading...</Typography>
        ) : (

          // Switches to a 2-column layout at 'md' rather than 'lg', so the
          // settings/stats column sits beside the preview on mid-size
          // screens instead of dropping full-width below it. MirrorView is
          // paired directly against the settings/stats column here (rather
          // than the combined view+toolbar block) so Stack's default
          // align-items='stretch' gives them matching heights at 'md'+ -
          // StatsSummary then pushes itself to the bottom of that shared
          // height (see its own marginTop:'auto'), landing its bottom edge
          // on MirrorView's bottom edge specifically, not the toolbar's.
          // The toolbar (+ pinned chip) render in their own row below,
          // width-capped to match MirrorView so they don't stretch wider
          // than the preview above them.
          <Stack gap={6}>
            <Stack direction={{xs: 'column', md: 'row'}} gap={6}>
              <MirrorView
                mirror={mirror}
                settings={settings}
                onSettingsChange={handleSettingsChange}
                imageRef={imageRef}
                size={MAIN_PREVIEW_SIZE}
              />
              <Stack flex={1} minWidth={0} gap={6}>
                {/* flex:1 fills whatever space is left above the Divider/
                    StatsSummary once the column stretches to match
                    MirrorView's height at 'md'+ (a no-op in column mode,
                    where this Stack has no stretched height to grow into) -
                    justifyContent:'center' then centers ParamsPanel within
                    that space, between the top of MirrorView and the top
                    of StatsSummary. */}
                <Box sx={{flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center'}}>
                  <ParamsPanel substrateInfo={substrateInfo} setSubstrateInfo={setSubstrateInfo} contours={contours} />
                </Box>
                <Divider />
                <StatsSummary
                  mirror={mirror}
                  label={label}
                  substrateInfo={substrateInfo}
                  outsideContour={outsideContour}
                  insideContour={insideContour}
                  rabbetContour={rabbetContour}
                  shopSettings={shopSettings}
                  costFactors={costFactors}
                  products={products}
                  tabVisible={tabVisible}
                  pricingColumnVisible={pricingColumnVisible}
                  include={include}
                  onIncludeChange={handleIncludeChange}
                  preset={preset}
                  onPresetChange={handlePresetChange}
                  pricingOverrides={pricingOverrides}
                  onPricingOverrideCommit={handlePricingOverrideCommit}
                  onPricingOverrideRevert={handlePricingOverrideRevert}
                  weightOverrides={weightOverrides}
                  onWeightOverrideCommit={handleWeightOverrideCommit}
                  onWeightOverrideRevert={handleWeightOverrideRevert}
                  notes={notes}
                  notesKey={notesKey}
                  onNotesChange={handleNotesChange}
                  inLightbox={Boolean( selectedId )}
                />
              </Stack>
            </Stack>
            <div style={{width: MAIN_PREVIEW_SIZE, maxWidth: '100%'}}>
              <MirrorToolbar settings={settings} onSettingsChange={handleSettingsChange} imageRef={imageRef} />
              {pinned && (
                <Chip
                  className='mbs-2'
                  size='small'
                  color='primary'
                  variant='outlined'
                  icon={<i className='ri-pushpin-2-fill' />}
                  label='Settings pinned - unaffected by lightbox selection'
                />
              )}
            </div>
          </Stack>
        )}
      </CardContent>

      <LightboxBar
        gallery={gallery}
        contours={contours}
        selectedId={selectedId}
        onSelect={loadEntry}
        onRemove={removeFromLightbox}
        onReorder={reorderGallery}
        onPrint={() => setPrintReportUrl( reportHref( '/calculator/report/lightbox', {gallery: encodeEntryList( gallery )} ) )}
        onClear={clearLightbox}
        proposal={proposal}
        onCreateProposal={() => setCreatingProposal( true )}
        onUpdateProposal={saveToProposal}
        isSaving={isSavingProposal}
      />
      {creatingProposal && <CreateProposalDialog gallery={gallery} onClose={() => setCreatingProposal( false )} />}

      <ViewSettingsDialog
        open={viewSettingsOpen}
        onClose={() => setViewSettingsOpen( false )}
        tabVisible={tabVisible}
        onToggleTab={key => setTabVisible( prev => ({...prev, [key]: !prev[key]}) )}
        pricingColumnVisible={pricingColumnVisible}
        onTogglePricingColumn={key => setPricingColumnVisible( prev => ({...prev, [key]: !prev[key]}) )}
        pinned={pinned}
        onTogglePinned={handleTogglePinned}
      />

      {/* Print reports render here, in an in-page iframe, rather than a
          separate tab/window - see the printReportUrl state comment above
          for why (Safari cross-tab print bug). The report page's own Print
          button calls window.print() from inside the iframe, which prints
          only the iframe's document. */}
      <Dialog fullScreen open={Boolean( printReportUrl )} onClose={() => setPrintReportUrl( null )}>
        <DialogTitle className='flex items-center justify-between'>
          Report Preview
          <IconButton onClick={() => setPrintReportUrl( null )}>
            <i className='ri-close-line' />
          </IconButton>
        </DialogTitle>
        <DialogContent style={{padding: 0, display: 'flex'}}>
          {printReportUrl && (
            <iframe
              key={printReportUrl}
              src={printReportUrl}
              title='Report Preview'
              style={{width: '100%', height: '100%', border: 0, flex: 1}}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
