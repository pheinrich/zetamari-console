import { DataTypes } from 'sequelize'

import sequelize from '@/db/sequelize.js'
import Product from '@/db/models/Product'
import Order from '@/db/models/Order'

// One line of an Order. A product has one line per Order, except a Special
// SKU, which can have several (utils/specialSku.js) - hence the id, and
// `unique: false` below.
const OrderProduct = sequelize.define(
  'OrderProduct',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    orderId: { type: DataTypes.INTEGER, references: { model: Order, key: 'id' } },
    productId: { type: DataTypes.INTEGER, references: { model: Product, key: 'id' } },
    quantity: { type: DataTypes.FLOAT, defaultValue: 1 },

    // What this customer wants of the product, beyond the Product's own description
    description: { type: DataTypes.TEXT },
  },
  {
    timestamps: false,
  })

// foreignKey/otherKey pinned to the columns actually declared above -
// without them, belongsToMany invents its own PascalCase attributes
// (OrderId/ProductId) alongside the real orderId/productId columns.
// Those never existed as real DB columns (nothing ever wrote through
// this association until db/actions/order.js), but Sequelize still
// includes both spellings on OrderProduct.create()/.save(), and MySQL
// treats column names case-insensitively - producing "Column 'orderId'
// specified twice" the moment anything actually creates a row.
Order.belongsToMany( Product, { through: { model: OrderProduct, unique: false }, foreignKey: 'orderId', otherKey: 'productId' } )
Product.belongsToMany( Order, { through: { model: OrderProduct, unique: false }, foreignKey: 'productId', otherKey: 'orderId' } )

export default OrderProduct
