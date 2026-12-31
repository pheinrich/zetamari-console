'use strict'

/*
 * The one-way Artful Home sync (libs/channelOrders/artfulhomeSync.js):
 *   ChannelSyncs - whether it's on, how its last check went, and what paces
 *     its requests. A channel without a row is off.
 *   ChannelOrders.channelStatus, channelShipDate, channelShippedOn - where the
 *     order stands at its channel, as last checked.
 *   Orders.promisedDateWas - the promised date before the sync changed it,
 *     until someone has seen that it did.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize

    await queryInterface.createTable( 'ChannelSyncs', {
      channel: { type: DataTypes.STRING( 32 ), primaryKey: true },
      enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      enabledById: { type: DataTypes.INTEGER, allowNull: true, references: {model: 'People', key: 'id'}, onDelete: 'SET NULL', onUpdate: 'CASCADE' },
      checkedAt: { type: DataTypes.DATE, allowNull: true },
      error: { type: DataTypes.TEXT, allowNull: true },
      missing: { type: DataTypes.JSON, allowNull: true },
      nextRequestAt: { type: DataTypes.DATE( 3 ), allowNull: true },
      requestDay: { type: DataTypes.DATEONLY, allowNull: true },
      requestCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    } )

    await queryInterface.addColumn( 'ChannelOrders', 'channelStatus', {type: DataTypes.STRING( 32 ), allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'channelShipDate', {type: DataTypes.DATEONLY, allowNull: true} )
    await queryInterface.addColumn( 'ChannelOrders', 'channelShippedOn', {type: DataTypes.DATEONLY, allowNull: true} )
    await queryInterface.addColumn( 'Orders', 'promisedDateWas', {type: DataTypes.DATEONLY, allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'Orders', 'promisedDateWas' )
    await queryInterface.removeColumn( 'ChannelOrders', 'channelShippedOn' )
    await queryInterface.removeColumn( 'ChannelOrders', 'channelShipDate' )
    await queryInterface.removeColumn( 'ChannelOrders', 'channelStatus' )
    await queryInterface.dropTable( 'ChannelSyncs' )
  },
}
