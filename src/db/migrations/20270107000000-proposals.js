'use strict'

/*
 * Proposals: a Visualizer lightbox shared with a client by a link, with
 * what they may see and change, and ProposalEvents, each time one was
 * shared or viewed. See CONTEXT.md's Proposal and libs/proposals.js.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize
    const person = {type: DataTypes.INTEGER, allowNull: true, references: {model: 'People', key: 'id'}, onDelete: 'SET NULL', onUpdate: 'CASCADE'}

    await queryInterface.createTable( 'Proposals', {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      token: { type: DataTypes.STRING( 32 ), allowNull: false, unique: true },
      title: { type: DataTypes.STRING, allowNull: false },
      message: { type: DataTypes.TEXT, allowNull: true },
      customerId: person,
      linkEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      config: { type: DataTypes.JSON, allowNull: false },
      entries: { type: DataTypes.JSON, allowNull: false },
      costs: { type: DataTypes.JSON, allowNull: false },
      costsAt: { type: DataTypes.DATE, allowNull: false },
      createdById: person,
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false },
    } )

    await queryInterface.createTable( 'ProposalEvents', {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      proposalId: { type: DataTypes.INTEGER, allowNull: false, references: {model: 'Proposals', key: 'id'}, onDelete: 'CASCADE', onUpdate: 'CASCADE' },
      type: { type: DataTypes.ENUM( 'share', 'view' ), allowNull: false },
      at: { type: DataTypes.DATE, allowNull: false },
      ref: { type: DataTypes.STRING( 16 ), allowNull: true },
      method: { type: DataTypes.STRING( 16 ), allowNull: true },
      recipient: { type: DataTypes.STRING, allowNull: true },
      personId: person,
      visitor: { type: DataTypes.STRING( 36 ), allowNull: true },
      device: { type: DataTypes.STRING( 64 ), allowNull: true },
    } )

    await queryInterface.addIndex( 'ProposalEvents', ['proposalId', 'at'] )
  },

  async down( queryInterface )
  {
    await queryInterface.dropTable( 'ProposalEvents' )
    await queryInterface.dropTable( 'Proposals' )
  },
}
