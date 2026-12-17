'use strict'

/*
 * The QuickBooks document a Channel Order became when it was accepted
 * (libs/quickbooksSales.js): a sales receipt, an invoice (Squarespace
 * class seats) or an estimate (wholesale and other channels), with its
 * QuickBooks id and number, the QuickBooks customer it was made for, and,
 * for an invoice, the payment recorded against it.
 *
 * ChannelOrderLines.externalLineId: the channel's own id for a line,
 * where it has one - Etsy's transaction id, which a sales receipt's
 * Ref no carries.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {STRING} = Sequelize.DataTypes

    await queryInterface.addColumn( 'ChannelOrders', 'qboDocType', {type: STRING( 16 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'qboDocId', {type: STRING( 32 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'qboDocNumber', {type: STRING( 32 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'qboCustomerId', {type: STRING( 32 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'qboPaymentId', {type: STRING( 32 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrderLines', 'externalLineId', {type: STRING( 64 ), allowNull: true} )
  },

  async down( queryInterface )
  {
    for( const column of ['qboDocType', 'qboDocId', 'qboDocNumber', 'qboCustomerId', 'qboPaymentId'] )
      await queryInterface.removeColumn( 'ChannelOrders', column )

    await queryInterface.removeColumn( 'ChannelOrderLines', 'externalLineId' )
  },
}
