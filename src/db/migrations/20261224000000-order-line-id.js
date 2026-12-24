'use strict'

/*
 * OrderProducts.id: lets an Order carry several lines of one product, told
 * apart by their descriptions - Special SKUs, each a different custom
 * piece (see utils/specialSku.js). Existing rows are numbered in place.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'OrderProducts', 'id', {type: Sequelize.DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false, first: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'OrderProducts', 'id' )
  },
}
