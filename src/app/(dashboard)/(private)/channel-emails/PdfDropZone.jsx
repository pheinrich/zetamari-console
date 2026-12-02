'use client'

import { useState } from 'react'

import { toast } from 'react-toastify'

import FileDropZone from '@/components/FileDropZone'

const isPdfFile = f => f.type === 'application/pdf' || /\.pdf$/i.test( f.name )

// Order PDFs (an IndieMe invoice, a Faire packing slip) dropped on the
// Inbound page: each is posted on its own to /api/inbound-emails/upload,
// which stores and parses it as if it had been forwarded - see CONTEXT.md's
// Inbound Email entry. onUploaded() runs once any was stored.
export default function PdfDropZone( {onUploaded} )
{
  const [progress, setProgress] = useState( null )   // {done, total}

  async function upload( fileList )
  {
    const files = Array.from( fileList ).filter( isPdfFile )

    if( !files.length )
      return toast.error( 'Only PDF files can be uploaded here' )

    let staged = 0, already = 0

    setProgress( {done: 0, total: files.length} )

    try
    {
      for( const [i, file] of files.entries() )
      {
        const body = new FormData()

        body.append( 'file', file )

        const result = await fetch( '/api/inbound-emails/upload', {method: 'POST', body} )
          .then( r => r.json().catch( () => ({status: 'failed', error: `Upload failed (${r.status})`}) ) )
          .catch( error => ({status: 'failed', error: error.message}) )

        if( result.duplicate )
          already++
        else if( result.status === 'parsed' )
          staged++
        else if( result.status === 'ignored' )
          toast.warning( result.error ?? `${file.name} isn't an order PDF` )
        else
          toast.error( `${file.name}: ${result.error ?? 'couldn\'t be read'}` )

        setProgress( {done: i + 1, total: files.length} )
      }
    }
    finally
    {
      setProgress( null )
    }

    if( staged )
      toast.success( `Staged ${staged} order PDF${staged === 1 ? '' : 's'}` )

    if( already )
      toast.info( `${already} PDF${already === 1 ? ' was' : 's were'} already received` )

    await onUploaded?.()
  }

  return (
    <FileDropZone
      accept='application/pdf,.pdf'
      prompt='Drop order PDFs here - IndieMe invoices, Faire packing slips'
      onFiles={upload}
      progress={progress}
      verb='Reading'
    />
  )
}
