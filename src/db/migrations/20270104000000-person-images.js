'use strict'

/*
 * PersonImages: pictures attached to a contact. The files are private, in
 * S3 (libs/personImages.js); this keeps where each is and what it shows.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize

    await queryInterface.createTable( 'PersonImages', {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      personId: { type: DataTypes.INTEGER, allowNull: false, references: { model: 'People', key: 'id' }, onDelete: 'CASCADE', onUpdate: 'CASCADE' },
      fileKey: { type: DataTypes.STRING( 191 ), allowNull: false, unique: true },
      fileName: { type: DataTypes.STRING, allowNull: false },
      caption: { type: DataTypes.TEXT, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
    } )
  },

  async down( queryInterface )
  {
    await queryInterface.dropTable( 'PersonImages' )
  },
}
