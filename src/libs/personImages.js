import { randomUUID } from 'crypto'

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import sharp from 'sharp'

import Person from '@/db/models/Person'
import PersonImage from '@/db/models/PersonImage'
import { BUCKET, canStoreImages, s3Client } from '@/libs/imageStorage'
import { MAX_IMAGE_BYTES, PERSON_IMAGE_TYPES } from '@/utils/personImages'

// Pictures attached to contacts. They're about people, so unlike product
// images they're never public: they're kept apart, under
// images/contacts/<person>/ with random names, which the bucket policy
// denies to CloudFront, and shown through links to S3 that this makes for
// someone signed in and that expire.
//
// The browser uploads each straight to S3 on a presigned PUT
// (prepareUploads()), then addImages() records them. The IAM user needs
// s3:PutObject, s3:GetObject and s3:DeleteObject on images/contacts/*.
const UPLOAD_SECONDS = 600
const VIEW_SECONDS = 3600
const THUMBNAIL_PX = 256

const folderOf = personId => `images/contacts/${Number( personId )}/`

const viewUrl = (s3, key) => getSignedUrl( s3, new GetObjectCommand( {Bucket: BUCKET, Key: key} ), {expiresIn: VIEW_SECONDS} )

// People (plain objects) each with `thumbnailUrl`, a link to their
// thumbnail, or null, in place of its key.
export async function withThumbnails( people )
{
  const s3 = canStoreImages() && people.some( p => p.thumbnailKey ) ? s3Client() : null

  return Promise.all( people.map( async ({thumbnailKey, ...p}) => ({...p, thumbnailUrl: s3 && thumbnailKey ? await viewUrl( s3, thumbnailKey ) : null}) ) )
}

// Makes a contact's thumbnail from a square of one of their images: {left,
// top, size} as fractions of it (left and size of its width, top of its
// height), as it's seen, turned the way its camera says. It's a file of its
// own, so it outlives the image.
export async function makeThumbnail( imageId, {left, top, size} )
{
  if( ![left, top, size].every( n => Number.isFinite( n ) && n >= 0 && n <= 1 ) || !(size > 0) )
    throw new Error( 'Drag out a square on the image first' )

  const image = await PersonImage.findByPk( imageId, {include: [Person]} )

  if( !image )
    throw new Error( 'That image is no longer attached' )

  const s3 = s3Client()
  const file = await s3.send( new GetObjectCommand( {Bucket: BUCKET, Key: image.fileKey} ) )
  const original = await file.Body.transformToByteArray()
  const {width, height} = (await sharp( original ).metadata()).autoOrient

  // Whole pixels, still on the image after rounding
  const side = Math.max( 1, Math.min( Math.round( size * width ), width, height ) )

  const thumbnail = await sharp( original )
    .autoOrient()
    .extract( {left: Math.min( Math.round( left * width ), width - side ), top: Math.min( Math.round( top * height ), height - side ), width: side, height: side} )
    .resize( THUMBNAIL_PX, THUMBNAIL_PX )
    .flatten( {background: '#ffffff'} )
    .jpeg( {quality: 85} )
    .toBuffer()

  const key = `${folderOf( image.personId )}thumbnail-${randomUUID()}.jpg`

  await s3.send( new PutObjectCommand( {Bucket: BUCKET, Key: key, Body: thumbnail, ContentType: 'image/jpeg'} ) )
  await replaceThumbnail( image.Person, key, s3 )
}

export async function clearThumbnail( personId )
{
  const person = await Person.findByPk( personId )

  if( person?.thumbnailKey )
    await replaceThumbnail( person, null, s3Client() )
}

async function replaceThumbnail( person, key, s3 )
{
  const old = person.thumbnailKey

  await person.update( {thumbnailKey: key} )

  if( old )
    await deleteFiles( s3, [old] )
}

// Files nothing refers to any more; one that can't be deleted is only logged.
const deleteFiles = (s3, keys) => Promise.all( keys.map( Key => s3.send( new DeleteObjectCommand( {Bucket: BUCKET, Key} ) ).catch( error => console.error( `Couldn't delete ${Key}:`, error.message ) ) ) )

// Newest first -> [{id, url, fileName, caption, createdAt}]
export async function imagesOf( personId )
{
  const rows = await PersonImage.findAll( {where: {personId}, order: [['id', 'DESC']]} )

  if( !rows.length || !canStoreImages() )
    return []

  const s3 = s3Client()

  return Promise.all( rows.map( async r => ({
    id: r.id,
    url: await viewUrl( s3, r.fileKey ),
    fileName: r.fileName,
    caption: r.caption,
    createdAt: r.createdAt.toISOString(),
  }) ) )
}

// `files`: [{name, type, size}] -> [{key, uploadUrl}], in the same order.
// Throws an Error a person can read.
export async function prepareUploads( personId, files )
{
  if( !canStoreImages() )
    throw new Error( 'Image uploads aren\'t set up: PRODUCT_IMAGES_AWS_ACCESS_KEY_ID / _SECRET_ACCESS_KEY are missing' )

  if( !await Person.count( {where: {id: personId}} ) )
    throw new Error( 'That contact no longer exists' )

  for( const file of files )
  {
    if( !PERSON_IMAGE_TYPES[file.type] )
      throw new Error( `${file.name} isn't a kind of image browsers can show - save it as a JPEG or PNG first` )

    if( !(file.size > 0) || file.size > MAX_IMAGE_BYTES )
      throw new Error( `${file.name} is too big - the limit is ${MAX_IMAGE_BYTES / 1024 / 1024} MB` )
  }

  const s3 = s3Client()

  return Promise.all( files.map( async file => {
    const key = `${folderOf( personId )}${randomUUID()}.${PERSON_IMAGE_TYPES[file.type]}`

    return {key, uploadUrl: await getSignedUrl( s3, new PutObjectCommand( {Bucket: BUCKET, Key: key, ContentType: file.type} ), {expiresIn: UPLOAD_SECONDS} )}
  } ) )
}

// Records uploaded files, `uploads` being [{key, name}], once S3 has them.
export async function addImages( personId, uploads )
{
  const s3 = s3Client()

  for( const {key} of uploads )
  {
    if( !key.startsWith( folderOf( personId ) ) )
      throw new Error( 'That file isn\'t this contact\'s' )

    await s3.send( new HeadObjectCommand( {Bucket: BUCKET, Key: key} ) ).catch( () => { throw new Error( 'The upload didn\'t reach storage - try again' ) } )
  }

  for( const {key, name} of uploads )
    await PersonImage.findOrCreate( {where: {fileKey: key}, defaults: {personId, fileName: name.slice( 0, 255 )}} )
}

// Deletes the file, then its record - so if the file can't be deleted,
// nothing has changed.
export async function removeImage( id )
{
  const image = await PersonImage.findByPk( id )

  if( !image )
    return

  await s3Client().send( new DeleteObjectCommand( {Bucket: BUCKET, Key: image.fileKey} ) )
  await image.destroy()
}

// Deletes a person with `destroy()`, which takes their images' records
// along, then the files, their thumbnail's too.
export async function withImagesRemoved( personId, destroy )
{
  const images = await PersonImage.findAll( {where: {personId}, attributes: ['fileKey']} )
  const person = await Person.findByPk( personId, {attributes: ['id', 'thumbnailKey']} )
  const keys = [...images.map( i => i.fileKey ), person?.thumbnailKey].filter( Boolean )

  await destroy()

  if( keys.length )
    await deleteFiles( s3Client(), keys )
}
