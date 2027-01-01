'use strict'

/*
 * The daily check for new Etsy reviews (libs/channelOrders/etsyReviews.js).
 * ChannelSyncs.readThrough is when the newest one it has dealt with was
 * written. Reviews up to this starting point were copied in by hand and by a
 * one-off script, on 2026-12-31.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'ChannelSyncs', 'readThrough', {type: Sequelize.DataTypes.DATE, allowNull: true} )
    await queryInterface.bulkInsert( 'ChannelSyncs', [{channel: 'etsy', enabled: true, readThrough: '2026-12-18 00:00:00'}] )
  },

  async down( queryInterface )
  {
    await queryInterface.bulkDelete( 'ChannelSyncs', {channel: 'etsy'} )
    await queryInterface.removeColumn( 'ChannelSyncs', 'readThrough' )
  },
}
