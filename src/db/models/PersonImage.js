import { DataTypes } from 'sequelize'

import Person from '@/db/models/Person'
import sequelize from '@/db/sequelize.js'

// A picture attached to a contact: theirs alone, unlike a product's
// (Image), which products share. Its file is private - see
// libs/personImages.js.
const PersonImage = sequelize.define(
  'PersonImage',
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    personId: { type: DataTypes.INTEGER, allowNull: false, references: { model: Person, key: 'id' } },
    fileKey: { type: DataTypes.STRING( 191 ), allowNull: false, unique: true },   // in S3
    fileName: { type: DataTypes.STRING, allowNull: false },   // as it was uploaded
    caption: { type: DataTypes.TEXT },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  },
  {
    timestamps: false,
  })

PersonImage.belongsTo( Person, {foreignKey: 'personId'} )

export default PersonImage
