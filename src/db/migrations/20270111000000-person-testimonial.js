'use strict'

/*
 * People.testimonial: what a customer has said about the work, kept on their
 * Address Book page.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'People', 'testimonial', {type: Sequelize.DataTypes.TEXT, allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'People', 'testimonial' )
  },
}
