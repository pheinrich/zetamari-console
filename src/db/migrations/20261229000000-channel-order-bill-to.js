'use strict'

/*
 * ChannelOrders.billTo: the buyer's billing address, in shipTo's shape,
 * where the channel gives one (Squarespace). A class order has no ship-to,
 * so this is the only address its buyer comes with.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'ChannelOrders', 'billTo', {type: Sequelize.DataTypes.JSON, allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'ChannelOrders', 'billTo' )
  },
}
