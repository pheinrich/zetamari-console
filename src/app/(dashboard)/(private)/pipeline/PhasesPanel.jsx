'use client'

import { useMemo, useState, useTransition } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import ListItemText from '@mui/material/ListItemText'
import Menu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import Step from '@mui/material/Step'
import StepConnector from '@mui/material/StepConnector'
import StepLabel from '@mui/material/StepLabel'
import Stepper from '@mui/material/Stepper'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { styled } from '@mui/material/styles'

import { advancePieces, movePiecesToPhase, revertPieces } from '@/db/actions/piece'
import { getPhaseSequence } from '@/libs/pieceScheduling'
import { useTableViewState } from '@/hooks/useTableViewState'
import StepperWrapper from '@core/styles/stepper'
import StepperCustomDot from '@components/stepper-dot'
import CustomerName from '@/components/CustomerName'
import tableStyles from './PhasesPanel.module.css'

// CONTEXT.md's Production Phase order - every Piece.phase ENUM value,
// regardless of whether a given piece's own sequence (kit vs finished,
// see pieceScheduling.js's PHASE_SEQUENCES) actually passes through all
// of them. Glass will almost always be empty (advancePieces() auto-
// skips it whenever its duration is 0), but still shown for the rare
// piece actually sitting there with real hand-cut time pending.
const PHASE_ORDER = ['Design', 'CNC', 'Sanding', 'Assembly', 'Gluing', 'Grouting', 'Glass', 'Finishing', 'Ready']

const DEFAULT_VIEW = {
  activeTab: null, // null = "auto-pick the first non-empty phase" (see activePhase below)
}

// Matches the wizard-examples/property-listing reference's vertical
// Stepper treatment exactly (see StepperWrapper's own .MuiStepConnector-
// root rule, which this lengthens) - phase-to-phase connectors read as
// too short at this component's default spacing otherwise.
const ConnectorHeight = styled( StepConnector )( () => ({
  '& .MuiStepConnector-line': {
    minHeight: 20,
  },
}) )

// Committed (Explicit origin) gets a solid/filled marker, Projected
// (Computed origin) a hollow/outline one - deliberately not text, so the
// date columns stay narrow instead of widening for a Chip's label.
function originMarker( origin )
{
  if( 'explicit' === origin )
    return {icon: 'ri-checkbox-circle-fill', className: 'text-success', label: 'Committed'}
  if( 'computed' === origin )
    return {icon: 'ri-time-line', className: 'text-textSecondary', label: 'Projected'}
  if( 'default' === origin )
    return {icon: 'ri-calendar-line', className: 'text-textSecondary', label: 'Default: 3 business days after the order'}

  return null
}

// A date with its origin marker (committed, projected, or the default)
export function DateCell( {date, origin} )
{
  const marker = date ? originMarker( origin ) : null

  return (
    <div className='flex items-center gap-1'>
      <Typography variant='body2'>{date || '—'}</Typography>
      {marker && (
        <Tooltip title={marker.label}>
          <i className={`${marker.icon} ${marker.className}`} />
        </Tooltip>
      )}
    </div>
  )
}

// Small solid/round action button - IconButton alone (this template's
// only styling hook is a hover-state tint, see @core/theme/overrides/
// icon-button.js) reads as bare and easy to miss at this table's
// density, so this forces a filled circular button via sx instead.
function ActionButton( {icon, color, onClick, disabled, title} )
{
  return (
    <IconButton
      size='small'
      onClick={onClick}
      disabled={disabled}
      title={title}
      sx={{
        bgcolor: `${color}.main`,
        color: `${color}.contrastText`,
        '&:hover': {bgcolor: `${color}.dark`},
        '&.Mui-disabled': {bgcolor: 'action.disabledBackground', color: 'action.disabled'},
      }}
    >
      <i className={icon} style={{fontSize: '1rem'}} />
    </IconButton>
  )
}

// The Pipeline page's Phases tab: the Pieces still to ship (already
// narrowed by the page's search and Ship By filter), by production phase -
// a phase picked on the left, its Pieces listed on the right to advance
// or revert one step at a time, or selected together and moved to any
// earlier (Revert to) or later (Advance to) phase - each moving only
// those whose own sequence passes through it.
export default function PhasesPanel( {pieces} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [selectedByPhase, setSelectedByPhase] = useState( {} )
  const [moveMenu, setMoveMenu] = useState( null )   // {anchor, direction}, while a move menu is open
  const { view, updateView } = useTableViewState( 'production', DEFAULT_VIEW )

  const piecesByPhase = useMemo( () => {
    const grouped = Object.fromEntries( PHASE_ORDER.map( phase => [phase, []] ) )

    for( const piece of pieces )
      grouped[piece.phase]?.push( piece )

    // Ship-date soonest-first - the point of this screen is "what
    // should I work on," and urgency beats arrival order.
    for( const phase of PHASE_ORDER )
      grouped[phase].sort( (a, b) => (a.Order.shipDate ?? '').localeCompare( b.Order.shipDate ?? '' ) )

    return grouped
  }, [pieces] )

  const activePhase = view.activeTab && PHASE_ORDER.includes( view.activeTab )
    ? view.activeTab
    : PHASE_ORDER.find( phase => piecesByPhase[phase].length > 0 ) ?? PHASE_ORDER[0]

  const activeIndex = PHASE_ORDER.indexOf( activePhase )
  const rows = piecesByPhase[activePhase]
  const selected = selectedByPhase[activePhase] ?? new Set()
  const selectedPieces = rows.filter( p => selected.has( p.id ) )   // still shown - a filter can hide some
  const allSelected = rows.length > 0 && selectedPieces.length === rows.length

  // The phases each menu offers, and the selected Pieces that can go to one
  const targets = {
    revert: PHASE_ORDER.slice( 0, activeIndex ).reverse(),
    advance: PHASE_ORDER.slice( activeIndex + 1 ),
  }

  const movable = phase => selectedPieces.filter( p => getPhaseSequence( p.Product ).includes( phase ) )

  function toggleAll()
  {
    setSelectedByPhase( prev => ({...prev, [activePhase]: new Set( allSelected ? [] : rows.map( p => p.id ) )}) )
  }

  function toggle( pieceId )
  {
    setSelectedByPhase( prev => {
      const current = new Set( prev[activePhase] ?? [] )

      if( current.has( pieceId ) )
        current.delete( pieceId )
      else
        current.add( pieceId )

      return {...prev, [activePhase]: current}
    } )
  }

  function clearSelection()
  {
    setSelectedByPhase( prev => ({...prev, [activePhase]: new Set()}) )
  }

  function advance( pieceIds )
  {
    if( !pieceIds.length )
      return

    startTransition( async () => {
      try
      {
        const result = await advancePieces( pieceIds )

        if( result?.advanced )
          toast.success( `Advanced ${result.advanced} piece${1 === result.advanced ? '' : 's'}` )
        else
          toast.info( 'Nothing to advance - already at the last phase' )

        clearSelection()
        router.refresh()
      }
      catch( err )
      {
        toast.error( 'Failed to advance' )
      }
    } )
  }

  function revert( pieceIds )
  {
    if( !pieceIds.length )
      return

    startTransition( async () => {
      try
      {
        const result = await revertPieces( pieceIds )

        if( result?.reverted )
          toast.success( `Reverted ${result.reverted} piece${1 === result.reverted ? '' : 's'}` )
        else
          toast.info( 'Nothing to revert - already at the first phase' )

        clearSelection()
        router.refresh()
      }
      catch( err )
      {
        toast.error( 'Failed to revert' )
      }
    } )
  }

  function moveTo( phase, direction )
  {
    const pieceIds = movable( phase ).map( p => p.id )

    setMoveMenu( null )

    if( !pieceIds.length )
      return

    startTransition( async () => {
      try
      {
        const {moved, total} = await movePiecesToPhase( pieceIds, phase, direction )
        const what = `${moved} piece${1 === moved ? '' : 's'} to ${phase}`

        if( moved === total )
          toast.success( `Moved ${what}` )
        else
          toast.warning( `Moved ${what} - ${total - moved} couldn't go (picked for a Shipment?)` )

        clearSelection()
        router.refresh()
      }
      catch( err )
      {
        toast.error( `Failed to move to ${phase}` )
      }
    } )
  }

  const moveButton = direction => {
    const advancing = 'advance' === direction
    const arrow = <i className={advancing ? 'ri-arrow-right-line' : 'ri-arrow-left-line'} />

    return (
      <Button
        variant='contained'
        color={advancing ? 'primary' : 'secondary'}
        size='small'
        startIcon={advancing ? null : arrow}
        endIcon={<i className='ri-arrow-down-s-line' />}
        disabled={isPending || !selectedPieces.length || !targets[direction].length}
        onClick={e => setMoveMenu( {anchor: e.currentTarget, direction} )}
      >
        {advancing ? 'Advance to' : 'Revert to'} {selectedPieces.length > 0 ? `(${selectedPieces.length})` : ''}
      </Button>
    )
  }

  return (
    <Card>
      <div className='flex flex-col lg:flex-row'>
        <CardContent className='max-lg:border-be lg:border-ie lg:min-is-[220px] print-hide'>
          <StepperWrapper className='bs-full'>
            <Stepper activeStep={activeIndex} connector={<ConnectorHeight />} orientation='vertical'>
              {PHASE_ORDER.map( phase => (
                <Step key={phase} onClick={() => updateView( {activeTab: phase} )}>
                  <StepLabel className='p-0' slots={{stepIcon: StepperCustomDot}}>
                    <div className='flex items-center justify-between gap-3 is-full cursor-pointer'>
                      <Typography className='step-title' color='text.primary'>{phase}</Typography>
                      <Chip label={piecesByPhase[phase].length} variant='tonal' size='small' />
                    </div>
                  </StepLabel>
                </Step>
              ) )}
            </Stepper>
          </StepperWrapper>
        </CardContent>

        <CardContent className='flex-1 flex flex-col gap-3 !pbs-5'>
          <Typography variant='h6' className='print-only'>{activePhase} ({rows.length})</Typography>
          <div className='flex items-center justify-between print-hide'>
            {moveButton( 'revert' )}
            {moveButton( 'advance' )}
          </div>
          <Menu anchorEl={moveMenu?.anchor} open={!!moveMenu} onClose={() => setMoveMenu( null )}>
            {moveMenu && targets[moveMenu.direction].map( phase => {
              const n = movable( phase ).length

              return (
                <MenuItem key={phase} disabled={!n} onClick={() => moveTo( phase, moveMenu.direction )}>
                  <ListItemText
                    primary={phase}
                    secondary={n === selectedPieces.length ? null
                      : n ? `${n} of ${selectedPieces.length} pass through ${phase}`
                        : `Not in ${1 === selectedPieces.length ? 'this piece\'s' : 'these pieces\''} sequence`}
                  />
                </MenuItem>
              )
            } )}
          </Menu>

          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <thead>
                <tr>
                  <th className='print-hide'>
                    <Checkbox
                      size='small'
                      checked={allSelected}
                      indeterminate={selectedPieces.length > 0 && !allSelected}
                      onChange={toggleAll}
                      disabled={isPending || !rows.length}
                    />
                  </th>
                  <th>Product</th>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Grouting</th>
                  <th>Ship</th>
                  <th className='print-hide' />
                </tr>
              </thead>
              {0 === rows.length ? (
                <tbody>
                  <tr>
                    <td colSpan={7} className='text-center'>No pieces</td>
                  </tr>
                </tbody>
              ) : (
                <tbody>
                  {rows.map( piece => (
                    <tr key={piece.id}>
                      <td className='print-hide'>
                        <Checkbox
                          size='small'
                          checked={selected.has( piece.id )}
                          onChange={() => toggle( piece.id )}
                          disabled={isPending}
                        />
                      </td>
                      <td>
                        <Typography variant='body2' noWrap>{piece.Product?.name}</Typography>
                      </td>
                      <td>
                        <Link href={`/orders/${piece.Order?.id}`}>#{piece.Order?.id}</Link>
                      </td>
                      <td>
                        <CustomerName customer={piece.Order?.Customer} dense />
                      </td>
                      <td>
                        <DateCell date={piece.Order?.GroutingDay?.date} origin={piece.Order?.GroutingDay?.origin} />
                      </td>
                      <td>
                        <DateCell date={piece.Order?.shipDate} origin={piece.Order?.shipDateOrigin} />
                      </td>
                      <td className='print-hide'>
                        <div className='flex items-center gap-1'>
                          <ActionButton
                            icon='ri-arrow-left-line'
                            color='secondary'
                            onClick={() => revert( [piece.id] )}
                            disabled={isPending}
                            title='Revert'
                          />
                          <ActionButton
                            icon='ri-arrow-right-line'
                            color='primary'
                            onClick={() => advance( [piece.id] )}
                            disabled={isPending}
                            title='Advance'
                          />
                        </div>
                      </td>
                    </tr>
                  ) )}
                </tbody>
              )}
            </table>
          </div>
        </CardContent>
      </div>
    </Card>
  )
}
