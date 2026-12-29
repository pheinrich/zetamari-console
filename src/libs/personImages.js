import { randomUUID } from 'crypto'

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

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

const folderOf = personId => `images/contacts/${Number( personId )}/`

// Newest first -> [{id, url, fileName, caption, createdAt}]
export async function imagesOf( personId )
{
  const rows = await PersonImage.findAll( {where: {personId}, order: [['id', 'DESC']]} )

  if( !rows.length || !canStoreImages() )
    return []

  const s3 = s3Client()

  return Promise.all( rows.map( async r => ({
    id: r.id,
    url: await getSignedUrl( s3, new GetObjectCommand( {Bucket: BUCKET, Key: r.fileKey} ), {expiresIn: VIEW_SECONDS} ),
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
// along, then the files. A file that can't be deleted is only logged: the
// person is gone by then.
export async function withImagesRemoved( personId, destroy )
{
  const keys = (await PersonImage.findAll( {where: {personId}, attributes: ['fileKey']} )).map( i => i.fileKey )

  await destroy()

  if( !keys.length )
    return

  const s3 = s3Client()

  await Promise.all( keys.map( Key => s3.send( new DeleteObjectCommand( {Bucket: BUCKET, Key} ) ).catch( error => console.error( `Couldn't delete ${Key}:`, error.message ) ) ) )
}
