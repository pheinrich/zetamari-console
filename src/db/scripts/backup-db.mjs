/*
 * A full SQL backup of the dev or prod database - every table's structure
 * and rows - for restore-db.mjs to replay. (No mysqldump needed.)
 *
 * Each statement is written on its own line(s) ending in ';': row values
 * are escaped by mysql2, so a newline inside a value is written as \n.
 * JSON columns are read as their JSON text, not parsed - parsed objects
 * would be written as '[object Object]'. The output holds customer data:
 * write it outside the repository.
 *
 * Usage: node src/db/scripts/backup-db.mjs <out.sql> --db=dev|prod
 */
import { createWriteStream } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const out = args.find( a => !a.startsWith( '--' ) )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !out || !url )
{
  console.error( 'Usage: node src/db/scripts/backup-db.mjs <out.sql> --db=dev|prod' )
  process.exit( 1 )
}

const connection = await mysql.createConnection( {
  uri: url,
  dateStrings: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
  typeCast: ( field, next ) => (field.type === 'JSON' ? field.string( 'utf8' ) : next()),
} )

const file = createWriteStream( out )
const write = text => new Promise( resolve => (file.write( text ) ? resolve() : file.once( 'drain', resolve )) )
let total = 0

await write( 'SET FOREIGN_KEY_CHECKS=0;\nSET NAMES utf8mb4;\n' )

const [tables] = await connection.query( "SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'" )

for( const table of tables.map( r => Object.values( r )[0] ) )
{
  const [[create]] = await connection.query( `SHOW CREATE TABLE \`${table}\`` )

  await write( `\nDROP TABLE IF EXISTS \`${table}\`;\n${create['Create Table']};\n` )

  const [rows] = await connection.query( `SELECT * FROM \`${table}\`` )

  for( let i = 0; i < rows.length; i += 200 )
  {
    const chunk = rows.slice( i, i + 200 )
    const columns = Object.keys( chunk[0] )

    await write( connection.format( `INSERT INTO \`${table}\` (${columns.map( c => `\`${c}\`` ).join( ',' )}) VALUES ?;\n`, [chunk.map( r => columns.map( c => r[c] ) )] ) )
  }

  total += rows.length
}

await write( '\nSET FOREIGN_KEY_CHECKS=1;\n' )
file.end()
await new Promise( resolve => file.on( 'finish', resolve ) )
await connection.end()

console.log( `Backed up ${tables.length} tables, ${total} rows, from the ${db} database to ${out}` )
