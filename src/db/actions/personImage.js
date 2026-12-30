'use server'

import { unauthorized } from 'next/navigation'

import PersonImage from '@/db/models/PersonImage'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { addImages, clearThumbnail, imagesOf, makeThumbnail, prepareUploads, removeImage } from '@/libs/personImages'

// Pictures attached to contacts - see libs/personImages.js.

async function requireSession()
{
  if( !await auth() )
    unauthorized()

  await sequelize.sync()
}

export async function readPersonImages( personId )
{
  await requireSession()

  return imagesOf( personId )
}

// -> {uploads: [{key, uploadUrl}]} or {error}
export async function preparePersonImageUploads( personId, files )
{
  await requireSession()

  try
  {
    return {uploads: await prepareUploads( personId, files )}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

export async function addPersonImages( personId, uploads )
{
  await requireSession()

  try
  {
    await addImages( personId, uploads )

    return {success: true}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

export async function updatePersonImageCaption( id, caption )
{
  await requireSession()
  await PersonImage.update( {caption: caption?.trim() || null}, {where: {id}} )

  return {success: true}
}

export async function deletePersonImage( id )
{
  await requireSession()

  try
  {
    await removeImage( id )

    return {success: true}
  }
  catch( error )
  {
    return {error: `Couldn't delete the image, so it's still attached: ${error.message}`}
  }
}

// `square`: {left, top, size}, as makeThumbnail() takes it
export async function setPersonThumbnail( imageId, square )
{
  await requireSession()

  try
  {
    await makeThumbnail( imageId, square )

    return {success: true}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

export async function removePersonThumbnail( personId )
{
  await requireSession()
  await clearThumbnail( personId )

  return {success: true}
}
