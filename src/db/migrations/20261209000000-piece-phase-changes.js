'use strict'

/*
 * PiecePhaseChanges: a Piece's phase history - one row each time it moved
 * from one Production Phase to another (see CONTEXT.md's Piece Phase
 * Change). `fromPhase` is null for a Piece's entry into production;
 * `changedAt` may be null, and rows aren't required to be in phase order,
 * since history imported from the old order sheet is incomplete and not
 * always consistent. `source` says whether the console recorded it as it
 * happened or it was imported.
 */
const PHASES = ['Design', 'CNC', 'Sanding', 'Assembly', 'Gluing', 'Grouting', 'Glass', 'Finishing', 'Ready']

module.exports = {
  async up( queryInterface, Sequelize )
  {
    const { DataTypes } = Sequelize

    await queryInterface.createTable( 'PiecePhaseChanges', {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      pieceId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'Pieces', key: 'id' }, onDelete: 'CASCADE' },
      fromPhase: { type: DataTypes.ENUM( ...PHASES ), allowNull: true },
      toPhase: { type: DataTypes.ENUM( ...PHASES ), allowNull: false },
      changedAt: { type: DataTypes.DATE, allowNull: true },
      source: { type: DataTypes.ENUM( 'console', 'import' ), allowNull: false, defaultValue: 'console' },
    } )

    await queryInterface.addIndex( 'PiecePhaseChanges', ['pieceId', 'changedAt'] )
  },

  async down( queryInterface )
  {
    await queryInterface.dropTable( 'PiecePhaseChanges' )
  },
}
