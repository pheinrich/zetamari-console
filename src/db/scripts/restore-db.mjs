/*
 * Restores the dev or prod database from a backup-db.mjs backup: every
 * table in it is dropped and recreated with the backup's rows. Tables not
 * in the backup are left alone. Destructive: anything written since the
 * backup is lost, so it asks for --yes.
 *
 * Usage: node src/db/scripts/restore-db.mjs <backup.sql> --db=dev|prod --yes
 */
import { readFileSync } from 'fs'
import { createRequire } from 'module'

const require = createRequire( import.meta.url )

require( 'dotenv' ).config()

const mysql = require( 'mysql2/promise' )

const args = process.argv.slice( 2 )
const backup = args.find( a => !a.startsWith( '--' ) )
const db = args.find( a => a.startsWith( '--db=' ) )?.slice( 5 )
const url = {dev: process.env.DEV_DATABASE_URL, prod: process.env.PROD_DATABASE_URL}[db]

if( !backup || !url || !args.includes( '--yes' ) )
{
  console.error( 'Usage: node src/db/scripts/restore-db.mjs <backup.sql> --db=dev|prod --yes' )
  process.exit( 1 )
}

const text = readFileSync( backup, 'utf8' )

if( text.includes( "'[object Object]'" ) )
{
  console.error( 'This backup has JSON values written as [object Object] - restoring it would lose them' )
  process.exit( 1 )
}

const connection = await mysql.createConnection( url )
let statement = ''
let count = 0

for( const line of text.split( '\n' ) )
{
  if( !statement && !line.trim() )
    continue

  statement += (statement ? '\n' : '') + line

  if( line.endsWith( ';' ) )
  {
    await connection.query( statement.slice( 0, -1 ) )
    statement = ''
    count++
  }
}

await connection.end()

if( statement.trim() )
  throw new Error( 'The backup ends in the middle of a statement' )

console.log( `Restored ${backup} into the ${db} database (${count} statements)` )
