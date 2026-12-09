/*
 * One-off: undoes the double sourcing import-qbo-history.mjs created when
 * it linked a QuickBooks sale to an Order the console already had from a
 * channel's email. Those sales were copied into QuickBooks by hand from
 * the channel, so the channel's Channel Order is the one to keep: each
 * such QuickBooks Channel Order is unlinked from the Order and dismissed,
 * with a note naming what it duplicates. It stays in the database so the
 * import still recognizes the sale (and skips it) on a rerun.
 *
 * An Order whose only Channel Order is the QuickBooks one (entered by hand
 * in the console) keeps it: it's that Order's only record of its prices.
 *
 * Usage: node src/db/scripts/dedupe-qbo-links.mjs --db=dev|prod [--apply]
 * Without --apply it's a dry run, rolled back.
 */
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const apply = args.includes( '--apply' )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !url )
{
  console.error( 'Usage: node src/db/scripts/dedupe-qbo-links.mjs --db=dev|prod [--apply]' )
  process.exit( 1 )
}

const CHANNEL_NAMES = {
  artfulhome: 'Artful Home', etsy: 'Etsy', faire: 'Faire', givingtree: 'Giving Tree Gallery', houzz: 'Houzz',
  indieme: 'IndieMe', plumbottom: 'Plum Bottom Gallery', squarespace: 'Squarespace',
}

const connection = await mysql.createConnection( {uri: url, dateStrings: true} )

await connection.beginTransaction()

try
{
  // Each QuickBooks Channel Order linked to an Order that also has a
  // channel's own Channel Order
  const [links] = await connection.query( `
    SELECT l.channelOrderId, l.orderId, q.externalOrderId AS qbo,
      GROUP_CONCAT( DISTINCT CONCAT( c.channel, ' ', c.externalOrderId ) ORDER BY c.id SEPARATOR ', ' ) AS channels
    FROM ChannelOrderOrders l
    JOIN ChannelOrders q ON q.id = l.channelOrderId AND q.channel = 'quickbooks'
    JOIN ChannelOrderOrders l2 ON l2.orderId = l.orderId
    JOIN ChannelOrders c ON c.id = l2.channelOrderId AND c.channel <> 'quickbooks'
    GROUP BY l.channelOrderId, l.orderId, q.externalOrderId
    ORDER BY l.orderId` )

  for( const link of links )
  {
    const named = link.channels.split( ', ' ).map( s => s.replace( /^(\w+) /, ( m, ch ) => `${CHANNEL_NAMES[ch] ?? ch} ` ) ).join( ', ' )

    await connection.query( 'DELETE FROM ChannelOrderOrders WHERE channelOrderId = ? AND orderId = ?', [link.channelOrderId, link.orderId] )
    await connection.query(
      "UPDATE ChannelOrders SET status = 'dismissed', notes = CONCAT_WS( '\\n', notes, ? ) WHERE id = ?",
      [`Duplicate of ${named} (order #${link.orderId}), which was copied into QuickBooks by hand - not linked`, link.channelOrderId],
    )
    console.log( `QuickBooks ${link.qbo}: unlinked from order #${link.orderId}, dismissed (duplicate of ${named})` )
  }

  // Still linked: Orders whose only source is QuickBooks, for the record
  const [kept] = await connection.query( `
    SELECT l.orderId, q.externalOrderId AS qbo FROM ChannelOrderOrders l
    JOIN ChannelOrders q ON q.id = l.channelOrderId AND q.channel = 'quickbooks'
    JOIN Orders o ON o.id = l.orderId
    WHERE NOT EXISTS (SELECT 1 FROM Shipments s WHERE s.orderId = o.id AND s.notes LIKE 'Imported from%')` )

  for( const k of kept )
    console.log( `QuickBooks ${k.qbo}: kept on order #${k.orderId} (its only Channel Order)` )

  if( apply )
    await connection.commit()
  else
    await connection.rollback()

  console.log( `${apply ? 'Done' : 'Dry run (rolled back)'} in the ${db} database: ${links.length} unlinked and dismissed, ${kept.length} kept` )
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
