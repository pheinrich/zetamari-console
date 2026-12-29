import ChannelOrder, { ChannelOrderOrder } from '@/db/models/ChannelOrder'
import ChannelOrderLine from '@/db/models/ChannelOrderLine'
import LiveClassAttendee from '@/db/models/LiveClassAttendee'
import Order from '@/db/models/Order'
import OrderProduct from '@/db/models/OrderProduct'
import Person from '@/db/models/Person'
import Product from '@/db/models/Product'
import Role from '@/db/models/Role'
import '@/db/models/PersonRole'
import sequelize from '@/db/sequelize'
import { DIRECT_CHANNEL } from '@/libs/quickbooksSales'
import { customerDisplayName } from '@/utils/customerName'

// A direct sale: the sale behind an Order entered by hand, recorded as a
// Channel Order on the 'direct' channel so that it has prices and a
// QuickBooks document like any channel's sale (CONTEXT.md's Direct Sale,
// docs/adr/0010). It's made when its QuickBooks Invoice is started from
// the Order's page, from the Order's lines as they are then, each priced
// at the customer's tier (wholesale for a Wholesale Customer, else
// retail). A product with no price there takes its QuickBooks item's.
// Prices are corrected in QuickBooks, where the invoice is finished.
//
// Its order number is the Order's id. It's accepted from the start and
// never goes back to review: deleting its last Order deletes it, or
// dismisses it once it has a QuickBooks document (libs/orderLines.js).

// -> the Channel Order's id. Throws when the Order already has a sale
// behind it.
export async function recordDirectSale( orderId )
{
  return sequelize.transaction( async transaction => {
    const order = await Order.findByPk( orderId, {transaction, lock: transaction.LOCK.UPDATE} )

    if( !order )
      throw new Error( 'No such order' )

    if( await ChannelOrderOrder.count( {where: {orderId}, transaction} ) )
      throw new Error( 'This order already has a sale behind it - start its QuickBooks document from there' )

    if( await LiveClassAttendee.count( {where: {orderId}, transaction} ) )
      throw new Error( 'This order is for a class seat, which is billed on the class\'s invoice' )

    if( !order.customerId )
      throw new Error( 'Give the order a customer first' )

    const taken = await ChannelOrder.findOne( {where: {channel: DIRECT_CHANNEL, externalOrderId: String( order.id )}, transaction} )

    if( taken )
      throw new Error( `Order #${order.id} already has direct sale ${taken.id}, no longer linked to it` )

    const person = await Person.findByPk( order.customerId, {include: [{model: Role, attributes: ['name'], through: {attributes: []}}], transaction} )
    const wholesale = person.Roles.some( r => r.name === 'Wholesale Customer' )

    const rows = await OrderProduct.findAll( {where: {orderId}, order: [['id', 'ASC']], transaction} )

    if( !rows.length )
      throw new Error( 'The order has no products' )

    const products = new Map( (await Product.findAll( {where: {id: rows.map( r => r.productId )}, attributes: ['id', 'sku', 'name', 'priceRetail', 'priceWholesale'], transaction} )).map( p => [p.id, p] ) )

    const lines = rows.map( r => {
      const product = products.get( r.productId )
      const price = product && (wholesale ? product.priceWholesale : product.priceRetail)

      return {
        productId: r.productId,
        sku: product?.sku ?? null,
        description: r.description?.slice( 0, 1024 ) ?? null,
        quantity: Number( r.quantity ),
        unitPrice: price == null ? null : Number( price ),
      }
    } ).sort( (a, b) => (a.sku ?? '').localeCompare( b.sku ?? '', undefined, {numeric: true, sensitivity: 'base'} ) )

    const priced = lines.every( l => l.unitPrice !== null )
    const subtotal = priced ? Math.round( lines.reduce( (sum, l) => sum + l.unitPrice * l.quantity, 0 ) * 100 ) / 100 : null

    const sale = await ChannelOrder.create( {
      channel: DIRECT_CHANNEL,
      externalOrderId: String( order.id ),
      status: 'accepted',
      orderedOn: order.createdOn,
      buyerName: customerDisplayName( person ),
      buyerEmail: person.email || null,
      buyerPhone: person.phone || null,
      subtotal,
      customerId: person.id,
    }, {transaction} )

    await ChannelOrderLine.bulkCreate( lines.map( (l, i) => ({...l, channelOrderId: sale.id, position: i + 1}) ), {transaction} )
    await ChannelOrderOrder.create( {channelOrderId: sale.id, orderId: order.id}, {transaction} )

    return sale.id
  } )
}
