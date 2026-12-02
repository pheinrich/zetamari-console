'use client'

import { useRef, useState } from 'react'

import Button from '@mui/material/Button'
import LinearProgress from '@mui/material/LinearProgress'
import Typography from '@mui/material/Typography'

const isFileDrag = e => Array.from( e.dataTransfer?.types ?? [] ).includes( 'Files' )

// Dashed drop target plus an Upload button, for files of `accept` (an
// <input accept> value). onFiles( FileList ) gets whatever was dropped or
// chosen - filtering by type is the caller's. `progress` ({done, total})
// shows a bar while the caller uploads, and disables the button.
export default function FileDropZone( {accept, prompt, onFiles, progress = null, verb = 'Uploading'} )
{
  const [active, setActive] = useState( false )
  const fileInput = useRef( null )
  const depth = useRef( 0 )

  function enter( e )
  {
    if( !isFileDrag( e ) )
      return

    e.preventDefault()
    depth.current++
    setActive( true )
  }

  function leave()
  {
    if( --depth.current <= 0 )
    {
      depth.current = 0
      setActive( false )
    }
  }

  function drop( e )
  {
    e.preventDefault()
    depth.current = 0
    setActive( false )

    if( e.dataTransfer.files?.length )
      onFiles( e.dataTransfer.files )
  }

  return (
    <div
      onDragEnter={enter}
      onDragOver={e => isFileDrag( e ) && e.preventDefault()}
      onDragLeave={leave}
      onDrop={drop}
      className='flex flex-col items-center justify-center gap-3 rounded p-6 transition-colors'
      style={{
        border: `2px dashed var(--mui-palette-${active ? 'primary-main' : 'divider'})`,
        backgroundColor: active ? 'var(--mui-palette-primary-lightOpacity)' : 'transparent',
      }}
    >
      <i className={`ri-upload-cloud-2-line text-4xl ${active ? 'text-primary' : 'text-textSecondary'}`} />
      <Typography color={active ? 'primary' : 'text.secondary'}>
        {active ? 'Release to upload' : prompt}
      </Typography>
      <Button variant='outlined' onClick={() => fileInput.current?.click()} disabled={Boolean( progress )}>Upload</Button>
      <input
        ref={fileInput}
        type='file'
        accept={accept}
        multiple
        hidden
        onChange={e => {
          onFiles( e.target.files )
          e.target.value = ''
        }}
      />
      {progress && (
        <div className='is-full max-is-[320px]'>
          <LinearProgress variant='determinate' value={(progress.done / progress.total) * 100} />
          <Typography variant='caption' color='text.secondary'>{verb} {progress.done} of {progress.total}…</Typography>
        </div>
      )}
    </div>
  )
}
