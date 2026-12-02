'use client'

import { useState } from 'react'

import { toast } from 'react-toastify'

import FileDropZone from '@/components/FileDropZone'
import { createImages, prepareImageUploads } from '@/db/actions/productImage'

// Dashed drop target (plus an Upload button) for image files. Each file
// goes straight from the browser to S3 on a presigned PUT, then gets an
// Image row; onUploaded( images ) receives the new Images, in
// readImages()'s shape.
export default function ImageDropZone( {onUploaded} )
{
  const [uploading, setUploading] = useState( null )   // {done, total}

  async function upload( fileList )
  {
    const files = Array.from( fileList ).filter( f => f.type.startsWith( 'image/' ) )

    if( !files.length )
      return toast.error( 'Only image files can be uploaded' )

    setUploading( {done: 0, total: files.length} )

    try
    {
      const prepared = await prepareImageUploads( files.map( f => ({name: f.name, type: f.type, size: f.size}) ) )

      if( prepared.error )
        return toast.error( prepared.error )

      const done = []

      for( const [i, up] of prepared.uploads.entries() )
      {
        const response = await fetch( up.uploadUrl, {method: 'PUT', headers: {'Content-Type': up.contentType}, body: files[i]} )

        if( !response.ok )
        {
          toast.error( `Upload of ${up.name} failed (${response.status})` )
          continue
        }

        done.push( up.url )
        setUploading( {done: done.length, total: files.length} )
      }

      if( !done.length )
        return

      const result = await createImages( done )

      if( result.error )
        return toast.error( result.error )

      toast.success( `Uploaded ${done.length} image${done.length === 1 ? '' : 's'}` )
      await onUploaded?.( result.images )
    }
    catch( error )
    {
      // A browser PUT blocked by the bucket's CORS lands here
      toast.error( `Upload failed: ${error.message}` )
    }
    finally
    {
      setUploading( null )
    }
  }

  return <FileDropZone accept='image/*' prompt='Drop image file(s) here' onFiles={upload} progress={uploading} />
}
