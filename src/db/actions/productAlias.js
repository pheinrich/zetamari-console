'use server'

import { unauthorized } from 'next/navigation'

import { Op, UniqueConstraintError } from 'sequelize'

import Product from '@/db/models/Product'
import ProductAlias from '@/db/models/ProductAlias'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { matchUnmatchedLinesWithSku } from '@/libs/channelOrders/matching'

// Product Aliases - channel SKUs known to mean a Product (see
// ProductAlias.js). Created by matching a Channel Order Line by hand, or
// in the Parsed page's SKU Aliases dialog, which lists and edits them
// all; a product's own are also listed and removed on its page.

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
}

export async function readProductAliases( productId )
{
  await requireSession()

  const aliases = await ProductAlias.findAll( {where: {productId}, order: [['sku', 'ASC']]} )

  return aliases.map( a => a.toJSON() )
}

// Every alias with its Product, for the SKU Aliases dialog.
export async function readAllProductAliases()
{
  await requireSession()

  const aliases = await ProductAlias.findAll( {
    include: [{model: Product, attributes: ['id', 'sku', 'name', 'status']}],
    order: [['sku', 'ASC']],
  } )

  return aliases.map( a => a.toJSON() )
}

// Both return {success: true, matched} - how many unmatched lines on
// orders under review the alias now matches - or {error}. Changing an
// alias leaves lines it already matched as they are, like removing one.
export async function createProductAlias( {sku, productId} )
{
  await requireSession()

  return saveAlias( null, {sku, productId} )
}

// `fields` is either or both of {sku, productId}
export async function updateProductAlias( id, fields )
{
  await requireSession()

  const alias = await ProductAlias.findByPk( id )

  if( !alias )
    return {error: 'That alias no longer exists'}

  return saveAlias( alias, {sku: alias.sku, productId: alias.productId, ...fields} )
}

async function saveAlias( alias, {sku, productId} )
{
  sku = String( sku ?? '' ).trim()

  if( !sku )
    return {error: 'Enter the alias'}

  if( sku.length > 255 )
    return {error: 'That alias is too long'}

  if( !productId || !await Product.count( {where: {id: productId}} ) )
    return {error: 'That product no longer exists'}

  // A Product's own SKU always matches that Product (see matchSkus())
  if( await Product.count( {where: {sku}} ) )
    return {error: `${sku} is a product's own SKU, so it can't be an alias`}

  const taken = {error: `${sku} is already an alias`}

  if( await ProductAlias.count( {where: {sku, ...(alias && {id: {[Op.ne]: alias.id}})}} ) )
    return taken

  try
  {
    return await sequelize.transaction( async transaction => {
      if( alias )
        await alias.update( {sku, productId}, {transaction} )
      else
        await ProductAlias.create( {sku, productId}, {transaction} )

      return {success: true, matched: await matchUnmatchedLinesWithSku( sku, productId, transaction )}
    } )
  }
  catch( error )
  {
    if( error instanceof UniqueConstraintError )
      return taken

    return {error: error.message || 'Something went wrong saving the alias'}
  }
}

// Removing an alias doesn't unmatch lines it already matched.
export async function deleteProductAlias( id )
{
  await requireSession()

  await ProductAlias.destroy( {where: {id}} )

  return {success: true}
}
