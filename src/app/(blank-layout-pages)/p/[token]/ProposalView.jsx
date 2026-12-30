'use client'

import { useEffect, useRef, useState } from 'react'

import Alert from '@mui/material/Alert'
import Button from '@mui/material/Button'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import MirrorToolbar from '@/app/(dashboard)/(private)/calculator/MirrorToolbar'
import MirrorView from '@/app/(dashboard)/(private)/calculator/MirrorView'
import ParamsPanel from '@/app/(dashboard)/(private)/calculator/ParamsPanel'
import RichText from '@components/RichText'
import FooterContent from '@components/layout/vertical/FooterContent'
import { changeProposalPiece, recordProposalView } from '@/db/actions/proposalClient'
import { PRICE_LEVELS } from '@/utils/proposals'
import ClientLogo from './ClientLogo'

const PREVIEW_SIZE = 460
const THUMBNAIL_SIZE = 96
const NO_IMAGE_REF = {current: null}

// A random id for this browser, so a return visit isn't taken for someone
// else's; none if it won't keep one
function visitorId()
{
  try
  {
    const id = localStorage.getItem( 'zetamari-visitor' ) ?? Array.from( crypto.getRandomValues( new Uint8Array( 12 ) ), n => n.toString( 16 ).padStart( 2, '0' ) ).join( '' )

    localStorage.setItem( 'zetamari-visitor', id )

    return id
  }
  catch
  {
    return null
  }
}

// What a client sees: the chosen piece above, with whatever its config
// allows, and the lightbox below. Nothing they change here is saved. A
// new size or configuration is worked out on the server (libs/proposals.js).
export default function ProposalView( {token, shareRef, proposal} )
{
  const {dimensions, controls, configurations, choosePrice, title, message} = proposal
  const [pieces, setPieces] = useState( proposal.pieces )   // as this client has them
  const [selectedId, setSelectedId] = useState( pieces[0]?.id )
  const [priceLevel, setPriceLevel] = useState( 'wholesale' )   // of every piece, when they can choose
  const [error, setError] = useState( null )
  const [attempt, setAttempt] = useState( 0 )   // remounts the size inputs, after a refused size
  const [isWorking, setWorking] = useState( false )
  const imageRef = useRef( null )
  const viewed = useRef( false )

  const piece = pieces.find( p => p.id === selectedId )
  const original = proposal.pieces.find( p => p.id === selectedId )
  const canResize = Object.values( dimensions ).some( Boolean )
  const canChange = canResize || configurations.length > 0
  const changed = piece && (['width', 'height', 'border'].some( k => piece[k] !== original[k] ) || piece.configuration?.key !== original.configuration?.key)

  useEffect( () => {
    if( viewed.current )
      return

    viewed.current = true
    recordProposalView( token, shareRef, visitorId() ).catch( () => {} )
  }, [token, shareRef] )

  const change = (id, partial) => setPieces( prev => prev.map( p => p.id === id ? {...p, ...partial} : p ) )

  function select( id )
  {
    setSelectedId( id )
    setError( null )
  }

  function resize( {width, height, border} )
  {
    if( width !== piece.width || height !== piece.height || border !== piece.border )
      tryChange( {width, height, border} )
  }

  async function tryChange( partial )
  {
    const {width, height, border, configuration} = piece

    setWorking( true )
    setError( null )

    const result = await changeProposalPiece( token, piece.id, {width, height, border, configuration: configuration?.key, ...partial} ).catch( () => ({error: 'That didn\'t work. Please try again.'}) )

    setWorking( false )

    if( result.error )
    {
      setError( result.error )
      setAttempt( n => n + 1 )

      return
    }

    // The view stays as they have it
    const {settings, ...rest} = result.piece

    change( piece.id, rest )
  }

  function reset()
  {
    const {settings, ...rest} = original

    change( piece.id, rest )
    setError( null )
    setAttempt( n => n + 1 )
  }

  return (
    <div className='flex flex-col min-bs-[100dvh]'>
      <main className='flex flex-col gap-6 flex-auto is-full p-6 mli-auto' style={{maxInlineSize: 1100}}>
        <header className='flex flex-col gap-3'>
          <ClientLogo />
          <Typography variant='h4' component='h1' className='[overflow-wrap:anywhere]'>{title}</Typography>
          {message && <Typography className='whitespace-pre-line [overflow-wrap:anywhere]'>{message}</Typography>}
        </header>

        {piece && (
          <div className='flex flex-col md:flex-row gap-8'>
            <div style={{inlineSize: PREVIEW_SIZE, maxInlineSize: '100%'}}>
              <MirrorView
                mirror={piece.mirror}
                settings={piece.settings}
                onSettingsChange={controls.zoom ? settings => change( piece.id, {settings} ) : undefined}
                imageRef={imageRef}
                size={PREVIEW_SIZE}
              />
              {Object.values( controls ).some( Boolean ) && <MirrorToolbar settings={piece.settings} onSettingsChange={settings => change( piece.id, {settings} )} imageRef={imageRef} controls={controls} />}
            </div>
            <div className='flex flex-col gap-6 flex-1 min-is-0'>
              <Typography variant='h5' component='h2'>{piece.label}</Typography>
              <ParamsPanel
                key={`${piece.id}-${attempt}`}
                substrateInfo={{outsideId: 1, insideId: piece.hasInside ? 2 : undefined, width: piece.width, height: piece.height, border: piece.border}}
                setSubstrateInfo={resize}
                contours={[{id: 1, shape: piece.shape, svgData: !piece.shape}]}
                readOnly={{width: isWorking || !dimensions.width, height: isWorking || !dimensions.height, border: isWorking || !dimensions.border}}
              />
              {error && <Alert severity='warning'>{error}</Alert>}
              {canChange && (
                <div className='flex flex-wrap items-center justify-center gap-x-4'>
                  <Typography variant='body2'>Try other {[canResize && 'sizes', configurations.length > 0 && 'configurations'].filter( Boolean ).join( ' and ' )}. Your changes are only shown to you.</Typography>
                  {changed && <Button size='small' disabled={isWorking} onClick={reset}>Undo changes</Button>}
                </div>
              )}
              {piece.configuration && (configurations.length ? (
                <TextField select fullWidth label='Configuration' value={piece.configuration.key} disabled={isWorking} onChange={e => tryChange( {configuration: e.target.value} )}>
                  {configurations.map( c => <MenuItem key={c.key} value={c.key}>{c.label}</MenuItem> )}
                </TextField>
              ) : (
                <div>
                  <Typography variant='body2' color='text.secondary'>Configuration</Typography>
                  <Typography variant='h5' component='p'>{piece.configuration.label}</Typography>
                </div>
              ))}
              {piece.values.length > 0 && (
                <dl className='grid grid-cols-2 gap-6 m-0' style={{opacity: isWorking ? 0.5 : 1}}>
                  {piece.values.map( v => (
                    <div key={v.key}>
                      {v.prices && choosePrice ? (
                        <dt>
                          <ToggleButtonGroup exclusive size='small' color='primary' aria-label='Price' value={priceLevel} onChange={(e, level) => level && setPriceLevel( level )} className='mbe-1'>
                            {[...PRICE_LEVELS].reverse().map( l => <ToggleButton key={l.key} value={l.key} className='plb-0.5'>{l.label}</ToggleButton> )}
                          </ToggleButtonGroup>
                        </dt>
                      ) : (
                        <Typography component='dt' variant='body2' color='text.secondary'>{v.label}</Typography>
                      )}
                      <Typography component='dd' variant='h5' className='m-0'>{v.prices?.[priceLevel] ?? v.value}</Typography>
                    </div>
                  ) )}
                </dl>
              )}
              {piece.notes && (
                <div>
                  <Typography variant='body2' color='text.secondary' className='mbe-1'>Notes</Typography>
                  <RichText doc={piece.notes} />
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className='is-full pli-6 pbe-4 mli-auto' style={{maxInlineSize: 1100}}><FooterContent /></footer>

      <nav
        aria-label='Pieces'
        className='sticky block-end-0 flex gap-3 overflow-x-auto p-3'
        style={{
          zIndex: 1,
          backgroundColor: 'var(--mui-palette-background-paper)',
          borderBlockStart: '1px solid var(--mui-palette-divider)',
          paddingBlockEnd: 'calc(12px + env(safe-area-inset-bottom))',
        }}
      >
        {pieces.map( p => (
          <Tooltip key={p.id} title={p.label}>
            <button
              type='button'
              aria-current={p.id === selectedId}
              onClick={() => select( p.id )}
              className='shrink-0 flex flex-col gap-1 p-0 border-0 bg-transparent cursor-pointer text-start'
              style={{font: 'inherit', color: 'inherit', inlineSize: THUMBNAIL_SIZE}}
            >
              <span style={{display: 'block', borderRadius: 4, outline: p.id === selectedId ? '2px solid var(--mui-palette-primary-main)' : 'none', outlineOffset: 2}}>
                <MirrorView mirror={p.mirror} settings={{...p.settings, showDims: 0}} imageRef={NO_IMAGE_REF} size={THUMBNAIL_SIZE} />
              </span>
              <Typography variant='caption' className='truncate is-full'>{p.label}</Typography>
            </button>
          </Tooltip>
        ) )}
      </nav>
    </div>
  )
}
