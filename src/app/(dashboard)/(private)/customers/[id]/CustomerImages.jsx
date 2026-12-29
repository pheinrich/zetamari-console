'use client'

import { useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import FileDropZone from '@/components/FileDropZone'
import { useConfirm } from '@/contexts/confirmContext'
import { addPersonImages, deletePersonImage, preparePersonImageUploads, removePersonThumbnail, setPersonThumbnail, updatePersonImageCaption } from '@/db/actions/personImage'
import { PERSON_IMAGE_TYPES } from '@/utils/personImages'
import ThumbnailPicker from './ThumbnailPicker'

// The contact page's Images tab: their pictures, newest first, with a drop
// zone to add more. Clicking one opens it large, to caption or delete it,
// or to drag out their thumbnail on it.
// `images` comes from readPersonImages(); its links expire after an hour,
// so a page left open longer needs reloading.
export default function CustomerImages( {customerId, images, hasThumbnail} )
{
  const router = useRouter()
  const [progress, setProgress] = useState( null )   // {done, total}, while uploading
  const [openId, setOpenId] = useState( null )
  const open = images.find( i => i.id === openId )
  const [isPending, startTransition] = useTransition()

  function removeThumbnail()
  {
    startTransition( async () => {
      const result = await removePersonThumbnail( customerId ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Thumbnail removed' )
      router.refresh()
    } )
  }

  async function upload( fileList )
  {
    const files = Array.from( fileList )

    if( !files.length )
      return

    setProgress( {done: 0, total: files.length} )

    try
    {
      const prepared = await preparePersonImageUploads( customerId, files.map( f => ({name: f.name, type: f.type, size: f.size}) ) )

      if( prepared.error )
        return toast.error( prepared.error )

      const done = []

      for( const [i, {key, uploadUrl}] of prepared.uploads.entries() )
      {
        const response = await fetch( uploadUrl, {method: 'PUT', headers: {'Content-Type': files[i].type}, body: files[i]} )

        if( response.ok )
          done.push( {key, name: files[i].name} )
        else
          toast.error( `Upload of ${files[i].name} failed (${response.status})` )

        setProgress( {done: i + 1, total: files.length} )
      }

      if( !done.length )
        return

      const result = await addPersonImages( customerId, done )

      if( result.error )
        return toast.error( result.error )

      toast.success( `Added ${done.length} image${done.length === 1 ? '' : 's'}` )
      router.refresh()
    }
    catch( error )
    {
      toast.error( `Upload failed: ${error.message}` )
    }
    finally
    {
      setProgress( null )
    }
  }

  return (
    <Card>
      <CardHeader
        title='Images'
        subheader='Private: only people signed in to the console can see these. Open one to make a thumbnail from it.'
        action={hasThumbnail && <Button size='small' color='secondary' disabled={isPending} onClick={removeThumbnail}>Remove thumbnail</Button>}
      />
      <CardContent className='flex flex-col gap-6'>
        {images.length > 0 && (
          <div className='grid gap-4 grid-cols-2 lg:grid-cols-3'>
            {images.map( image => (
              <button
                key={image.id}
                type='button'
                onClick={() => setOpenId( image.id )}
                className='flex flex-col gap-1 p-0 border-0 bg-transparent cursor-pointer text-start'
                style={{font: 'inherit', color: 'inherit'}}
              >
                <img src={image.url} alt={image.caption ?? image.fileName} loading='lazy' className='is-full rounded object-cover' style={{aspectRatio: '1'}} />
                <Typography variant='body2' color={image.caption ? 'text.primary' : 'text.secondary'} className='is-full truncate'>{image.caption ?? image.fileName}</Typography>
              </button>
            ) )}
          </div>
        )}
        <FileDropZone accept={Object.keys( PERSON_IMAGE_TYPES ).join( ',' )} prompt='Drop images here' onFiles={upload} progress={progress} />
      </CardContent>
      {open && <ImageDialog key={open.id} image={open} onClose={() => setOpenId( null )} />}
    </Card>
  )
}

function ImageDialog( {image, onClose} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const [picking, setPicking] = useState( false )   // a thumbnail
  const [square, setSquare] = useState( null )
  const [caption, setCaption] = useState( image.caption ?? '' )

  function finish( result, message )
  {
    if( result.error )
      return toast.error( result.error )

    toast.success( message )
    onClose()
    router.refresh()
  }

  function save()
  {
    startTransition( async () => finish( await updatePersonImageCaption( image.id, caption ).catch( error => ({error: error.message}) ), 'Caption saved' ) )
  }

  function saveThumbnail()
  {
    startTransition( async () => finish( await setPersonThumbnail( image.id, square ).catch( error => ({error: error.message}) ), 'Thumbnail saved' ) )
  }

  function stopPicking()
  {
    setPicking( false )
    setSquare( null )
  }

  async function remove()
  {
    if( !await confirm( `Delete ${image.fileName}? This can't be undone.`, {confirmText: 'Delete', destructive: true} ) )
      return

    startTransition( async () => finish( await deletePersonImage( image.id ).catch( error => ({error: error.message}) ), 'Image deleted' ) )
  }

  if( picking )
    return (
      <Dialog open onClose={stopPicking} maxWidth='md' fullWidth>
        <DialogTitle>Make a thumbnail</DialogTitle>
        <DialogContent>
          <ThumbnailPicker src={image.url} alt={image.caption ?? image.fileName} onChange={setSquare} />
        </DialogContent>
        <DialogActions>
          <Button color='secondary' onClick={stopPicking}>Back</Button>
          <Button variant='contained' disabled={isPending || !square} onClick={saveThumbnail}>{isPending ? 'Saving...' : 'Save thumbnail'}</Button>
        </DialogActions>
      </Dialog>
    )

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle className='break-all'>
        {image.fileName}
        <Typography variant='body2' color='text.secondary'>Added {new Date( image.createdAt ).toLocaleDateString()}</Typography>
      </DialogTitle>
      <DialogContent className='flex flex-col gap-4'>
        <a href={image.url} target='_blank' rel='noopener noreferrer' className='flex justify-center'>
          <img src={image.url} alt={image.caption ?? image.fileName} className='max-is-full rounded object-contain' style={{maxBlockSize: '60vh'}} />
        </a>
        <TextField fullWidth multiline label='Caption' value={caption} onChange={e => setCaption( e.target.value )} />
      </DialogContent>
      <DialogActions>
        <Button color='error' disabled={isPending} onClick={remove} className='mie-auto'>Delete</Button>
        <Button disabled={isPending} onClick={() => setPicking( true )} startIcon={<i className='ri-crop-line' />}>Make thumbnail</Button>
        <Button color='secondary' onClick={onClose}>Close</Button>
        <Button variant='contained' disabled={isPending || caption.trim() === (image.caption ?? '')} onClick={save}>Save caption</Button>
      </DialogActions>
    </Dialog>
  )
}
