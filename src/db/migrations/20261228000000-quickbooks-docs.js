'use strict'

/*
 * QuickBooksDocs: the QuickBooks sales documents of each sale (Channel
 * Order) - any number, since an estimate is later invoiced and a sale was
 * sometimes entered as two. Takes over from ChannelOrders' single
 * qboDocType/qboDocId/qboDocNumber, copied here. Those columns stay for
 * now, unused, so the console deployed before this keeps working until the
 * new one is out; a later migration can drop them.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize

    await queryInterface.createTable( 'QuickBooksDocs', {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      channelOrderId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'ChannelOrders', key: 'id' }, onDelete: 'CASCADE' },
      type: { type: DataTypes.STRING( 16 ), allowNull: false },
      qboId: { type: DataTypes.STRING( 32 ), allowNull: false },
      docNumber: { type: DataTypes.STRING( 32 ), allowNull: true },
    } )

    await queryInterface.addIndex( 'QuickBooksDocs', ['channelOrderId', 'type', 'qboId'], {unique: true, name: 'quick_books_docs_sale_doc'} )
    await queryInterface.addIndex( 'QuickBooksDocs', ['type', 'qboId'], {name: 'quick_books_docs_doc'} )

    await queryInterface.sequelize.query( `
      INSERT INTO QuickBooksDocs (channelOrderId, type, qboId, docNumber)
      SELECT id, qboDocType, qboDocId, qboDocNumber FROM ChannelOrders WHERE qboDocId IS NOT NULL AND qboDocType IS NOT NULL` )
  },

  async down( queryInterface )
  {
    await queryInterface.dropTable( 'QuickBooksDocs' )
  },
}
