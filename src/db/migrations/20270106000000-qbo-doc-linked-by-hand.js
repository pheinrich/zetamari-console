'use strict'

/*
 * QuickBooksDocs.linkedByHand: the document was made in QuickBooks and
 * linked here by its number, so it can be unlinked while it still exists
 * (libs/quickbooksLinks.js).
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'QuickBooksDocs', 'linkedByHand', {type: Sequelize.DataTypes.BOOLEAN, allowNull: false, defaultValue: false} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'QuickBooksDocs', 'linkedByHand' )
  },
}
