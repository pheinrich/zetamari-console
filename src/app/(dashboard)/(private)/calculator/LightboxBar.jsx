'use client'

import { useEffect, useRef, useState } from 'react'

import Button from '@mui/material/Button'
import GlobalStyles from '@mui/material/GlobalStyles'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'

import themeConfig from '@configs/themeConfig'
import { useSettings } from '@core/hooks/useSettings'
import useVerticalNav from '@menu/hooks/useVerticalNav'
import LightboxStrip from './LightboxStrip'

// The lightbox: the saved prototypes, fixed to the bottom edge of the
// screen beside the app's nav, with its actions at the left. The page's
// footer and Back to Top button make room for it by --bottom-bar-height
// (see StyledFooter and ScrollToTop). `proposal` ({id, title}) is the one
// whose pieces are being edited, if any.
export default function LightboxBar( {proposal, onCreateProposal, onUpdateProposal, isSaving, gallery, contours, selectedId, onSelect, onRemove, onReorder, onPrint, onClear} )
{
  const bar = useRef( null )
  const [height, setHeight] = useState( 0 )
  const { settings } = useSettings()
  const { isBreakpointReached, isCollapsed, width = 260, collapsedWidth = 68, transitionDuration = 300 } = useVerticalNav()
  const empty = 0 === gallery.length

  useEffect( () => {
    const observer = new ResizeObserver( () => setHeight( bar.current?.offsetHeight ?? 0 ) )

    observer.observe( bar.current )

    return () => observer.disconnect()
  }, [] )

  return (
    <>
      <GlobalStyles styles={{':root': {'--bottom-bar-height': `${height}px`}}} />
      <section
        ref={bar}
        aria-label='Lightbox'
        style={{
          position: 'fixed',
          insetBlockEnd: 0,
          insetInlineEnd: 0,
          insetInlineStart: isBreakpointReached ? 0 : isCollapsed ? collapsedWidth : width,
          transition: `inset-inline-start ${transitionDuration}ms ease-in-out`,
          zIndex: 8,   // under the nav (9), which opens over it
          paddingBlockEnd: 'env(safe-area-inset-bottom)',
          backgroundColor: 'var(--mui-palette-background-paper)',
          borderBlockStart: '1px solid var(--mui-palette-divider)',
          boxShadow: '0 -4px 8px -4px rgb(var(--mui-mainColorChannels-shadow) / 0.42)',
        }}
      >
        <div
          className='flex items-center gap-4 mli-auto'
          style={{
            paddingBlock: 4,
            paddingInline: themeConfig.layoutPadding,
            maxInlineSize: 'compact' === settings.contentWidth ? themeConfig.compactContentWidth : undefined,
          }}
        >
          <div className='shrink-0'>
            <Typography variant='subtitle1' component='h2'>Lightbox</Typography>
            {gallery.length > 1 && <Typography variant='caption' color='text.secondary' component='p'>Drag to reorder</Typography>}
            <div className='flex' style={{marginInlineStart: -5}}>
              <Tooltip title={empty ? 'Add prototypes to the lightbox first' : 'Print a report of the lightbox'}>
                <span>
                  <IconButton size='small' onClick={onPrint} disabled={empty} aria-label='Print a report of the lightbox'>
                    <i className='ri-printer-line' />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title='Remove all lightbox entries'>
                <span>
                  <IconButton size='small' onClick={onClear} disabled={empty} aria-label='Remove all lightbox entries'>
                    <i className='ri-delete-bin-line' />
                  </IconButton>
                </span>
              </Tooltip>
            </div>
          </div>
          <div className='flex-1 min-is-0'>
            <LightboxStrip gallery={gallery} contours={contours} selectedId={selectedId} onSelect={onSelect} onRemove={onRemove} onReorder={onReorder} />
          </div>
          <div className='shrink-0 flex flex-col gap-2'>
            {proposal && (
              <Tooltip title={`Replace the pieces of "${proposal.title}" with these`}>
                <span>
                  <Button fullWidth size='small' variant='contained' disabled={empty || isSaving} onClick={onUpdateProposal}>{isSaving ? 'Saving...' : 'Update Proposal'}</Button>
                </span>
              </Tooltip>
            )}
            <Button size='small' variant='outlined' disabled={empty || isSaving} onClick={onCreateProposal}>{proposal ? 'New Proposal' : 'Create Proposal'}</Button>
          </div>
        </div>
      </section>
    </>
  )
}
