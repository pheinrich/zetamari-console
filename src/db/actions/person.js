'use server'

import { notFound, unauthorized } from 'next/navigation'

import { Op, Sequelize } from 'sequelize'
import bcrypt from 'bcryptjs'

import Address from '@/db/models/Address'
import Person from '@/db/models/Person'
import PersonImage from '@/db/models/PersonImage'
import Role from '@/db/models/Role'

// Side-effect import - wires up Person.belongsToMany(Role) (setRoles()
// below) and the reverse association. Not referenced directly here.
import '@/db/models/PersonRole'
import CustomerSource from '@/db/models/CustomerSource'
import Event from '@/db/models/Event'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Product from '@/db/models/Product'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import LiveClass from '@/db/models/LiveClass'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { isDiscountEligible, DEFAULT_DISCOUNT_PERCENT } from '@/libs/customerLoyalty'
import { deleteOwnedAddress, saveOwnedAddress } from '@/libs/addresses'
import { withImagesRemoved, withThumbnails } from '@/libs/personImages'
import { cleanRichText, richTextLength } from '@/utils/richText'

// Users and Customers were merged into one People table (see
// 20260917010000-merge-people.js and CONTEXT.md's Person entry) - what
// used to be User.js/Customer.js's two action files is now this one.
// The /users and /customers pages both read/write Person; the only
// thing distinguishing "a User" from "a Contact" is whether a password
// is set (see readUsers()/readCustomers() below) - there's no separate
// stored flag, same spirit as the old "is a student" derivation.
// Which capacities a Person acts in (Owner, Admin, Retail Customer,
// Student, ...) are Role assignments (setPersonRoles()), not columns.

// Never select the hashed password out to the client.
const PUBLIC_ATTRIBUTES = {exclude: ['password']}

async function setPersonRoles( personId, roleIds, transaction )
{
  const person = await Person.findByPk( personId, {transaction} )

  if( person )
    await person.setRoles( roleIds || [], {transaction} )
}

// --- Users (People with a password - can log in) --------------------------

export async function createUser( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  if( !data.password )
    return {error: 'Password is required'}

  try
  {
    const person = await sequelize.transaction( async t => {
      const created = await Person.create( {
        firstName: data.firstName || null,
        lastName: data.lastName || null,
        email: data.email,
        password: data.password,
      }, {transaction: t} )

      await setPersonRoles( created.id, data.roleIds, t )
      await saveOwnedAddress( created, data.address, t )

      return created
    } )

    return {success: true, id: person.id}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
      return {error: error.errors.map( (e) => e.message ).join( '; ' )}

    return {error: error.message || 'An unexpected error occurred while creating the user'}
  }
}

export async function readUser( id, eager )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( id, {attributes: PUBLIC_ATTRIBUTES, include: eager ? [Role] : undefined} )

  return person?.toJSON()
}

export async function readUsers()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const people = await Person.findAll( {
    where: {password: {[Op.ne]: null}},
    attributes: PUBLIC_ATTRIBUTES,
    include: [Role],
  } )

  return people.map( p => p.toJSON() )
}

export async function updateUser( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( data.id )

  if( !person )
    notFound()

  try
  {
    await sequelize.transaction( async t => {
      // A blank password leaves the existing one unchanged - Person has
      // no beforeUpdate hook (only beforeCreate), so this path hashes a
      // newly-supplied password itself, same as User.js used to.
      const password = data.password ? await bcrypt.hash( data.password, 10 ) : person.password

      await person.update( {
        firstName: data.firstName || null,
        lastName: data.lastName || null,
        email: data.email,
        password,
      }, {transaction: t} )

      await setPersonRoles( person.id, data.roleIds, t )
    } )

    return {success: true}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
      return {error: error.errors.map( (e) => e.message ).join( '; ' )}

    return {error: error.message || 'An unexpected error occurred while updating the user'}
  }
}

export async function deleteUser( id )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( id )

  if( !person )
    notFound()

  await withImagesRemoved( id, () => sequelize.transaction( async t => {
    await person.destroy( {transaction: t} )
    await deleteOwnedAddress( person, t )
  } ) )
}

// Every Person, regardless of Role or password - for pickers that
// genuinely mean "anyone" (e.g. a Basic Event's Participants multi-
// select, where a participant could be staff, a customer, or a student).
export async function readPeople()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const people = await Person.findAll( {attributes: PUBLIC_ATTRIBUTES} )

  return people.map( p => p.toJSON() )
}

// --- Customers/Contacts (People, regardless of password) ------------------

export async function countCustomerClasses( customerId )
{
  return LiveClassAttendee.count( {
    where: {customerId, status: ['enrolled', 'completed']},
  } )
}

export async function createCustomer( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  try
  {
    const person = await sequelize.transaction( async t => {
      const created = await Person.create( {
        firstName: data.firstName || null,
        lastName: data.lastName || null,
        company: data.company || null,
        email: data.email || null,
        phone: data.phone || null,
        notes: data.notes || null,
        website: data.website || null,
        acceptsEmailMarketing: parseEmailMarketing( data.acceptsEmailMarketing ),
        discountPercent: null != data.discountPercent && '' !== data.discountPercent ? Number( data.discountPercent ) : null,
      }, {transaction: t} )

      await setPersonRoles( created.id, data.roleIds, t )

      return created
    } )

    return {success: true, id: person.id}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
    {
      const message = error.errors.map( (e) => e.message ).join( '; ' )

      return {error: `Validation failed: ${message}`}
    }

    return {error: error.message || 'An unexpected error occurred while creating the customer'}
  }
}

// acceptsEmailMarketing is tri-state (see the Person model's doc
// comment): the form submits 'true'/'false'/'unknown' (a Select, not a
// checkbox, since a checkbox can't represent "unknown"). Anything other
// than the literal strings 'true'/'false' - including 'unknown' itself
// or a missing value - resolves to null.
function parseEmailMarketing( value )
{
  if( 'true' === value )
    return true

  if( 'false' === value )
    return false

  return null
}

// `eager` pulls in everything the detail page shows: sources (with their
// linked Event, for art_show/conference sources), class attendances
// (with their LiveClass), and assigned Roles.
export async function readCustomer( id, eager )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  if( eager )
  {
    const person = await Person.findByPk( id, {
      include: [
        {model: CustomerSource, as: 'CustomerSources', include: [Event]},
        {model: LiveClassAttendee, as: 'LiveClassAttendees', include: [LiveClass]},
        Role,
        Address,
      ],
    } )

    return person && (await withThumbnails( [person.toJSON()] ))[0]
  }

  const person = await Person.findByPk( id, {include: [Role, Address]} )

  return person?.toJSON()
}

// A customer's order history, with each order's item count (a grouped
// count against OrderProducts).
// A customer's Orders, newest first, each with its lines as the Pipeline's
// Orders tab shows them: [{productId, quantity, sku}], and `itemCount`,
// their total quantity.
export async function readCustomerOrders( customerId )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  const orders = await Order.findAll( {where: {customerId}, attributes: ['id', 'createdOn'], order: [['createdOn', 'DESC'], ['id', 'DESC']], raw: true} )

  if( 0 === orders.length )
    return []

  const lines = await OrderProduct.findAll( {where: {orderId: orders.map( o => o.id )}, attributes: ['orderId', 'productId', 'quantity'], raw: true} )
  const productIds = [...new Set( lines.map( l => l.productId ) )]
  const products = productIds.length ? await Product.findAll( {where: {id: productIds}, attributes: ['id', 'sku'], raw: true} ) : []
  const skuById = Object.fromEntries( products.map( p => [p.id, p.sku] ) )
  const linesByOrderId = {}

  for( const l of lines )
    (linesByOrderId[l.orderId] ??= []).push( {productId: l.productId, quantity: Number( l.quantity ), sku: skuById[l.productId] ?? null} )

  return orders.map( o => {
    const orderLines = linesByOrderId[o.id] ?? []

    return {...o, lines: orderLines, itemCount: orderLines.reduce( (n, l) => n + l.quantity, 0 )}
  } )
}

export async function readCustomers()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const customers = await Person.findAll( {where: {password: null}, include: [Role, Address]} )

  if( 0 === customers.length )
    return []

  // Order count / class count per customer for the list view - grouped
  // queries rather than eager-loading every row, same approach
  // readSuppliers() uses for productCount.
  const orderCounts = await Order.findAll( {
    where: {customerId: customers.map( c => c.id )},
    attributes: ['customerId', [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'count']],
    group: ['customerId'],
  } )

  const orderCountByCustomerId = {}

  for( const c of orderCounts )
    orderCountByCustomerId[c.customerId] = Number( c.get( 'count' ) )

  const classCounts = await LiveClassAttendee.findAll( {
    where: {customerId: customers.map( c => c.id ), status: ['enrolled', 'completed']},
    attributes: ['customerId', [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'count']],
    group: ['customerId'],
  } )

  const classCountByCustomerId = {}

  for( const c of classCounts )
    classCountByCustomerId[c.customerId] = Number( c.get( 'count' ) )

  const pictured = await PersonImage.findAll( {attributes: ['personId'], group: ['personId'], raw: true} )
  const picturedIds = new Set( pictured.map( i => i.personId ) )

  // Plain objects, not Sequelize instances - needed once this crosses
  // into a 'use client' table component (same reasoning as readProducts).
  // A list only needs to know there's a testimonial, not all it says.
  return withThumbnails( customers.map( c => {
    const {testimonial, ...customer} = c.toJSON()

    return {
      ...customer,
      orderCount: orderCountByCustomerId[c.id] || 0,
      classCount: classCountByCustomerId[c.id] || 0,
      hasThumbnail: Boolean( customer.thumbnailKey ),
      hasImages: picturedIds.has( c.id ),
      hasTestimonial: Boolean( testimonial ),
    }
  } ) )
}

export async function updateCustomer( data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( data.id )

  if( !person )
    notFound()

  await sequelize.transaction( async t => {
    await person.update( {
      firstName: data.firstName || null,
      lastName: data.lastName || null,
      company: data.company || null,
      email: data.email || null,
      phone: data.phone || null,
      notes: data.notes || null,
      website: data.website || null,
      acceptsEmailMarketing: parseEmailMarketing( data.acceptsEmailMarketing ),
      discountPercent: null != data.discountPercent && '' !== data.discountPercent ? Number( data.discountPercent ) : null,
    }, {transaction: t} )

    await setPersonRoles( person.id, data.roleIds, t )
    await saveOwnedAddress( person, data.address, t )
  } )

  return person.toJSON()
}

export async function deleteCustomer( id )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( id )

  if( !person )
    notFound()

  await withImagesRemoved( id, () => sequelize.transaction( async t => {
    await person.destroy( {transaction: t} )
    await deleteOwnedAddress( person, t )
  } ) )
}

const MAX_TESTIMONIAL = 20_000   // characters

// Their testimonial (rich text), saved from its own tab rather than with
// updateCustomer() -> {testimonial} as saved (null when emptied), or {error}
export async function saveTestimonial( id, doc )
{
  const session = await auth()

  if( !session )
    unauthorized()

  const testimonial = cleanRichText( doc )

  if( richTextLength( testimonial ) > MAX_TESTIMONIAL )
    return {error: 'That testimonial is too long to save'}

  const person = await Person.findByPk( id )

  if( !person )
    return {error: 'That contact no longer exists'}

  await person.update( {testimonial} )

  return {testimonial}
}

// --- Sources -------------------------------------------------------------
//
// Managed independently of the main Customer form (added from the detail
// page once a Customer already exists) - same "separate mini-CRUD, not
// bundled into one big form submit" approach as BomEditor.jsx's BOM
// lines/SupplierProduct pricing elsewhere in this app.

export async function addCustomerSource( customerId, data )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()

  try
  {
    const source = await CustomerSource.create( {
      customerId,
      sourceType: data.sourceType,
      sourceName: data.sourceName || null,
      eventId: data.eventId || null,
      externalId: data.externalId || null,
      notes: data.notes || null,
    } )

    return {success: true, id: source.id}
  }
  catch( error )
  {
    if( error instanceof Sequelize.ValidationError )
      return {error: error.errors.map( (e) => e.message ).join( '; ' )}

    return {error: error.message || 'An unexpected error occurred while adding the source'}
  }
}

export async function removeCustomerSource( id )
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const source = await CustomerSource.findByPk( id )

  if( !source )
    notFound()

  await source.destroy()
}

// --- Loyalty ---------------------------------------------------------------

// Called after recording a class enrollment (see liveClass.js's
// addLiveClassAttendee) - seeds Person.discountPercent to the standard
// 20% the first time a customer's class count crosses the discount
// threshold, but only if they don't already have a rate set (never
// clobbers a rate Angie already adjusted, up or down, by hand).
export async function seedDiscountIfEligible( customerId )
{
  if( !customerId )
    return

  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
  const person = await Person.findByPk( customerId )

  if( !person || null != person.discountPercent )
    return

  const classCount = await countCustomerClasses( customerId )

  if( isDiscountEligible( classCount ) )
    await person.update( {discountPercent: DEFAULT_DISCOUNT_PERCENT} )
}
