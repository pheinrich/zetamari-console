import { DataTypes } from 'sequelize'

import sequelize from '@/db/sequelize.js'
import Piece from '@/db/models/Piece'

// A Piece's move from one Production Phase to another - its phase history
// (see the 20261209000000-piece-phase-changes migration). fromPhase is
// null for its entry into production; changedAt may be missing on
// imported history, which also isn't guaranteed to be in phase order.
const PHASES = ['Design', 'CNC', 'Sanding', 'Assembly', 'Gluing', 'Grouting', 'Glass', 'Finishing', 'Ready']

const PiecePhaseChange = sequelize.define(
  'PiecePhaseChange',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    pieceId: { type: DataTypes.INTEGER, allowNull: false, references: { model: Piece, key: 'id' } },
    fromPhase: { type: DataTypes.ENUM( ...PHASES ), allowNull: true },
    toPhase: { type: DataTypes.ENUM( ...PHASES ), allowNull: false },
    changedAt: { type: DataTypes.DATE, allowNull: true },
    source: { type: DataTypes.ENUM( 'console', 'import' ), allowNull: false, defaultValue: 'console' },
  },
  {
    timestamps: false,
  })

Piece.hasMany( PiecePhaseChange, {as: 'PhaseChanges', foreignKey: 'pieceId', onDelete: 'CASCADE'} )
PiecePhaseChange.belongsTo( Piece, {foreignKey: 'pieceId'} )

export default PiecePhaseChange
