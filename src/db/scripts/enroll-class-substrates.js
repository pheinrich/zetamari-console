/*
 * One-off: gives the students already enrolled in upcoming classes their
 * class's included substrate, on an Order each, as those enrolled from now
 * on get by themselves (libs/classSubstrates.js).
 *
 * Usage: NODE_ENV=development|production node_modules/.bin/tsx \
 *   --tsconfig jsconfig.json -r dotenv/config \
 *   src/db/scripts/enroll-class-substrates.js [--set=<seat id>:<SKU|none> ...] [--apply]
 * NODE_ENV picks the database. --set gives a seat another substrate, or
 * none. Without --apply it only lists what it would do.
 */
import { Op } from 'sequelize'

import BasicEvent from '@/db/models/BasicEvent'
import LiveClass from '@/db/models/LiveClass'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Product from '@/db/models/Product'
import sequelize from '@/db/sequelize'
import { classDay, enrollSubstrate, setSeatSubstrate } from '@/libs/classSubstrates'
import { localDate } from '@/libs/channelOrders/classSeats'
import { includedSubstrateSku } from '@/utils/classSubstrates'

async function main()
{
  const args = process.argv.slice( 2 )
  const apply = args.includes( '--apply' )
  const chosen = new Map( args.filter( a => a.startsWith( '--set=' ) ).map( a => a.slice( 6 ).split( ':' ) ) )

  const classes = (await LiveClass.findAll( {include: [{model: BasicEvent, attributes: ['startDatetime']}]} ))
    .filter( c => (classDay( c ) ?? '') >= localDate( Date.now() ) )
    .sort( (a, b) => classDay( a ).localeCompare( classDay( b ) ) )

  for( const liveClass of classes )
  {
    console.log( `\n${classDay( liveClass )} ${liveClass.name} (${liveClass.sku})` )

    for( const seat of await LiveClassAttendee.findAll( {where: {liveClassId: liveClass.id, status: 'enrolled', substrateId: null, orderId: {[Op.is]: null}}, order: [['id', 'ASC']]} ) )
    {
      const sku = chosen.get( String( seat.id ) ) ?? includedSubstrateSku( liveClass ) ?? 'none'
      const product = sku === 'none' ? null : await Product.findOne( {where: {sku}} )

      if( sku !== 'none' && !product )
        throw new Error( `No product ${sku}` )

      if( apply && product )
      {
        await sequelize.transaction( transaction => enrollSubstrate( seat, {}, transaction ) )
        await seat.reload()

        if( seat.substrateId !== product.id )
        {
          await setSeatSubstrate( seat.id, {substrateId: product.id} )
          await seat.reload()
        }
      }

      console.log( `  seat ${seat.id} ${[seat.firstName, seat.lastName].filter( Boolean ).join( ' ' ) || 'guest'}: ${sku}${seat.orderId ? ` -> Order #${seat.orderId}` : ''}${seat.upgradeNotes ? ` [${seat.upgradeNotes}]` : ''}` )
    }
  }

  console.log( apply ? '\nDone' : '\nNothing changed - add --apply' )
  await sequelize.close()
}

main().catch( error => {
  console.error( error )
  process.exit( 1 )
} )
