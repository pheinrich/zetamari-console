import { DataTypes } from 'sequelize'

import Person from '@/db/models/Person'
import sequelize from '@/db/sequelize.js'

// A Visualizer lightbox shared with a client by a link - see CONTEXT.md's
// Proposal and libs/proposals.js. `token` is the link's secret part.
// `config` is what the client may see and change (utils/proposals.js),
// `entries` the lightbox's pieces, and `costs` the contours, settings and
// cost factors as they were at `costsAt`, which its figures are made from.
// `seenEventId` is the latest of its events when its page was last opened in
// the console: views after it are new.
const Proposal = sequelize.define(
  'Proposal',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    token: { type: DataTypes.STRING( 32 ), allowNull: false, unique: true },
    title: { type: DataTypes.STRING, allowNull: false },
    message: { type: DataTypes.TEXT },
    customerId: { type: DataTypes.INTEGER, references: { model: Person, key: 'id' } },
    linkEnabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    config: { type: DataTypes.JSON, allowNull: false },
    entries: { type: DataTypes.JSON, allowNull: false },
    costs: { type: DataTypes.JSON, allowNull: false },
    costsAt: { type: DataTypes.DATE, allowNull: false },
    createdById: { type: DataTypes.INTEGER, references: { model: Person, key: 'id' } },
    seenEventId: { type: DataTypes.INTEGER },
  } )

Proposal.belongsTo( Person, {foreignKey: 'customerId', as: 'Customer', onDelete: 'SET NULL'} )
Proposal.belongsTo( Person, {foreignKey: 'createdById', as: 'CreatedBy', onDelete: 'SET NULL'} )

// Each time a Proposal was shared (by `personId`, with `recipient`, by
// `method`) or viewed, or `personId` replaced its pieces or turned its link
// off or on. `ref` tags a share's link, and says which share's
// link a view came by. `visitor` is a random id kept by the browser, to
// tell a return visit from another person's.
export const ProposalEvent = sequelize.define(
  'ProposalEvent',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    proposalId: { type: DataTypes.INTEGER, allowNull: false, references: { model: Proposal, key: 'id' } },
    type: { type: DataTypes.ENUM( 'share', 'view', 'pieces', 'linkOff', 'linkOn' ), allowNull: false },
    at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    ref: { type: DataTypes.STRING( 16 ) },
    method: { type: DataTypes.STRING( 16 ) },
    recipient: { type: DataTypes.STRING },
    personId: { type: DataTypes.INTEGER, references: { model: Person, key: 'id' } },
    visitor: { type: DataTypes.STRING( 36 ) },
    device: { type: DataTypes.STRING( 64 ) },
  },
  {
    timestamps: false,
    indexes: [{fields: ['proposalId', 'at']}],
  } )

Proposal.hasMany( ProposalEvent, {as: 'Events', foreignKey: 'proposalId', onDelete: 'CASCADE'} )
ProposalEvent.belongsTo( Proposal, {foreignKey: 'proposalId'} )
ProposalEvent.belongsTo( Person, {foreignKey: 'personId', as: 'Person', onDelete: 'SET NULL'} )

export default Proposal
