'use strict'

/*
 * Proposals.seenEventId: the latest of its ProposalEvents when its page was
 * last opened in the console. Views since then are new, and count in the
 * menu's bubble. Not a reference: only compared with, never followed.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'Proposals', 'seenEventId', {type: Sequelize.DataTypes.INTEGER, allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'Proposals', 'seenEventId' )
  },
}
