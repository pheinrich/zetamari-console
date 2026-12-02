'use strict'

/*
 * OrderProducts.description: free text about one line of an Order - what
 * this customer wants of that product (a color, an inscription, a note on
 * the size) - beside the Product's own description. Optional.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'OrderProducts', 'description', {type: Sequelize.DataTypes.TEXT, allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'OrderProducts', 'description' )
  },
}
