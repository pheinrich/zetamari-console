'use strict'

/*
 * ProposalEvents also records changes to a Proposal: its pieces being
 * replaced, and its link being turned off or on.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize

    await queryInterface.changeColumn( 'ProposalEvents', 'type', { type: DataTypes.ENUM( 'share', 'view', 'pieces', 'linkOff', 'linkOn' ), allowNull: false } )
  },

  async down( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize

    await queryInterface.bulkDelete( 'ProposalEvents', {type: ['pieces', 'linkOff', 'linkOn']} )
    await queryInterface.changeColumn( 'ProposalEvents', 'type', { type: DataTypes.ENUM( 'share', 'view' ), allowNull: false } )
  },
}
