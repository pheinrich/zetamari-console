import { DataTypes } from 'sequelize'

import Person from '@/db/models/Person'
import sequelize from '@/db/sequelize.js'

// A sales channel the console checks on its own ('artfulhome' - see
// libs/channelOrders/artfulhomeSync.js). Off until someone turns it on, and
// turned off again, with the reason in `error`, if the channel refuses us.
// `missing` lists its recent orders the console doesn't have. Etsy's row is
// for its reviews (etsyReviews.js): `readThrough` is when the newest dealt
// with was written, and `missing` those without a customer here.
// `nextRequestAt`, `requestDay` and `requestCount` pace the requests.
const ChannelSync = sequelize.define(
  'ChannelSync',
  {
    channel: { type: DataTypes.STRING( 32 ), primaryKey: true },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    enabledById: { type: DataTypes.INTEGER, references: { model: Person, key: 'id' } },
    checkedAt: { type: DataTypes.DATE },
    error: { type: DataTypes.TEXT },
    missing: { type: DataTypes.JSON },
    readThrough: { type: DataTypes.DATE },
    nextRequestAt: { type: DataTypes.DATE( 3 ) },
    requestDay: { type: DataTypes.DATEONLY },
    requestCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
  },
  {
    timestamps: false,
  } )

ChannelSync.belongsTo( Person, {foreignKey: 'enabledById', as: 'EnabledBy', onDelete: 'SET NULL'} )

export default ChannelSync
