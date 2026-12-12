'use strict'

/*
 * A new CustomerSource category: a partner venue where Angie teaches on
 * site (e.g. Luna Mosaic Arts, Marvelous Mosaic) - not online learning,
 * not a show, not a retailer.
 */
const BEFORE = ['website', 'software', 'online_learning', 'art_show', 'conference', 'retail']

module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.changeColumn( 'CustomerSources', 'sourceType', {
      type: Sequelize.ENUM( ...BEFORE, 'class_venue' ),
      allowNull: false,
    } )
  },

  // Fails while any source is still a class venue - recategorize those first
  async down( queryInterface, Sequelize )
  {
    await queryInterface.changeColumn( 'CustomerSources', 'sourceType', {
      type: Sequelize.ENUM( ...BEFORE ),
      allowNull: false,
    } )
  },
}
