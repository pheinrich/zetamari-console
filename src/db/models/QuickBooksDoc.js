import { DataTypes } from 'sequelize'

import sequelize from '@/db/sequelize.js'
import ChannelOrder from '@/db/models/ChannelOrder'

// A QuickBooks sales document of a sale (Channel Order): `type` is
// 'SalesReceipt', 'Invoice' or 'Estimate', `qboId` its QuickBooks id and
// `docNumber` the number people know it by. A sale can have several: an
// estimate and the invoice made from it (libs/quickbooksDocs.js), or a
// sale entered as two. `linkedByHand`: made in QuickBooks and linked here
// by its number (libs/quickbooksLinks.js), not started by the console.
const QuickBooksDoc = sequelize.define(
  'QuickBooksDoc',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    channelOrderId: { type: DataTypes.INTEGER, allowNull: false, references: { model: ChannelOrder, key: 'id' } },
    type: { type: DataTypes.STRING( 16 ), allowNull: false },
    qboId: { type: DataTypes.STRING( 32 ), allowNull: false },
    docNumber: { type: DataTypes.STRING( 32 ) },
    linkedByHand: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  },
  {
    tableName: 'QuickBooksDocs',
    timestamps: false,
    indexes: [
      {unique: true, name: 'quick_books_docs_sale_doc', fields: ['channelOrderId', 'type', 'qboId']},
      {name: 'quick_books_docs_doc', fields: ['type', 'qboId']},
    ],
  })

ChannelOrder.hasMany( QuickBooksDoc, {as: 'QboDocs', foreignKey: 'channelOrderId', onDelete: 'CASCADE'} )
QuickBooksDoc.belongsTo( ChannelOrder, {foreignKey: 'channelOrderId'} )

export default QuickBooksDoc
