/*
 * One-off: fills in ChannelOrders.billTo from the Squarespace emails already
 * received, and gives that address to the customers of accepted ones who
 * have none.
 *
 * Usage: node src/db/scripts/backfill-bill-to.mjs --db=dev|prod [--apply]
 * Without --apply it's a dry run, rolled back.
 */
import { createRequire } from 'module'

import PostalMime from 'postal-mime'

import { parseSquarespaceOrder, SQUARESPACE_NEW_ORDER_SUBJECT } from '../../libs/channelOrders/squarespace.js'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !url )
{
  console.error( 'Usage: node src/db/scripts/backfill-bill-to.mjs --db=dev|prod [--apply]' )
  process.exit( 1 )
}

const FIELDS = ['street1', 'street2', 'city', 'state', 'postalCode', 'country']
const connection = await mysql.createConnection( {uri: url, dateStrings: true, timezone: 'Z'} )
const q = async ( sql, params ) => (await connection.query( sql, params ))[0]

await connection.beginTransaction()

try
{
  const rows = await q( `
    SELECT co.id, co.externalOrderId, co.status, co.customerId, e.subject, e.raw
    FROM ChannelOrders co JOIN InboundEmails e ON e.channelOrderId = co.id
    WHERE co.channel = 'squarespace' AND co.billTo IS NULL ORDER BY co.id, e.id` )

  const done = new Set()
  let addresses = 0

  for( const row of rows )
  {
    if( done.has( row.id ) || !row.raw )
      continue

    const mail = await new PostalMime().parse( row.raw )

    if( !SQUARESPACE_NEW_ORDER_SUBJECT.test( (mail.subject ?? '').replace( /\s+/g, ' ' ).trim() ) )
    {
      console.log( `${row.externalOrderId}: an email that isn't a plain new-order one - skipped` )
      continue
    }

    const {externalOrderId, billTo} = parseSquarespaceOrder( mail.html, mail.subject )

    if( externalOrderId !== row.externalOrderId || !billTo )
    {
      console.log( `${row.externalOrderId}: no billing address found` )
      continue
    }

    done.add( row.id )
    await q( 'UPDATE ChannelOrders SET billTo = ? WHERE id = ?', [JSON.stringify( billTo ), row.id] )

    const [person] = row.status === 'accepted' ? await q( 'SELECT id FROM People WHERE id = ? AND addressId IS NULL', [row.customerId] ) : []

    if( person )
    {
      const {insertId} = await q( 'INSERT INTO Addresses SET ?', [Object.fromEntries( FIELDS.map( f => [f, billTo[f] ?? null] ) )] )

      await q( 'UPDATE People SET addressId = ? WHERE id = ?', [insertId, person.id] )
      addresses++
      console.log( `${row.externalOrderId}: customer #${person.id} gets ${[billTo.city, billTo.state].filter( Boolean ).join( ', ' )}` )
    }
  }

  console.log( `${done.size} orders with a billing address, ${addresses} customers given theirs` )

  if( apply )
    await connection.commit()
  else
    await connection.rollback()

  console.log( apply ? `Applied to ${db}` : 'Dry run: rolled back' )
}
catch( error )
{
  await connection.rollback()
  throw error
}
finally
{
  await connection.end()
}
