/*
 * One-off: removes QuickBooks as a CustomerSource where it only mirrors
 * another channel. Sales from SquareSpace, Etsy, Teachable and the rest
 * were copied into QuickBooks by hand, and the Customer Master List
 * tagged their customers QBO as well - the same day as their real
 * source. A customer keeps QuickBooks as a source when it's their only
 * one, or when any of their QuickBooks sales was paid directly (cash,
 * check, Square in person, ACH): a sale QuickBooks itself recorded.
 *
 * Usage: node src/db/scripts/prune-qbo-sources.mjs --db=dev|prod --expect=<customers> [--apply]
 * Without --apply it's a dry run, rolled back. It stops unless exactly
 * --expect customers would lose their QuickBooks source.
 */
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const expect = Number( args.find( a => a.startsWith( '--expect=' ) )?.slice( 9 ) )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !url || !expect )
{
  console.error( 'Usage: node src/db/scripts/prune-qbo-sources.mjs --db=dev|prod --expect=<customers> [--apply]' )
  process.exit( 1 )
}

const DIRECT = ['Cash', 'Check', 'Square', 'ACH']

const connection = await mysql.createConnection( {uri: url, dateStrings: true} )

await connection.beginTransaction()

try
{
  // Customers with a QuickBooks source and another, none of whose
  // QuickBooks sales was paid directly
  const [customers] = await connection.query( `
    SELECT DISTINCT q.customerId
    FROM CustomerSources q
    WHERE q.sourceName LIKE 'QuickBooks%'
      AND EXISTS (SELECT 1 FROM CustomerSources o
        WHERE o.customerId = q.customerId AND o.sourceName NOT LIKE 'QuickBooks%')
      AND NOT EXISTS (SELECT 1 FROM ChannelOrders c
        WHERE c.customerId = q.customerId AND c.channel = 'quickbooks' AND c.paymentType IN (?))`, [DIRECT] )

  const ids = customers.map( c => c.customerId )

  if( ids.length !== expect )
    throw new Error( `${ids.length} customers qualify, not the ${expect} expected - nothing changed` )

  const [result] = await connection.query(
    `DELETE FROM CustomerSources WHERE sourceName LIKE 'QuickBooks%' AND customerId IN (?)`, [ids] )

  const [[left]] = await connection.query(
    `SELECT COUNT(*) n FROM CustomerSources WHERE sourceName LIKE 'QuickBooks%'` )

  console.log( `${ids.length} customers, ${result.affectedRows} QuickBooks sources removed, ${left.n} remain` )

  if( apply )
  {
    await connection.commit()
    console.log( `Applied to ${db}.` )
  }
  else
  {
    await connection.rollback()
    console.log( 'Dry run - rolled back. Add --apply to keep it.' )
  }
}
catch( error )
{
  await connection.rollback()
  console.error( error.message )
  process.exitCode = 1
}
finally
{
  await connection.end()
}
