'use strict'

/*
 * People.thumbnailKey: a contact's square thumbnail, cut from one of their
 * images - a private file of its own in S3 (libs/personImages.js).
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    await queryInterface.addColumn( 'People', 'thumbnailKey', {type: Sequelize.DataTypes.STRING( 191 ), allowNull: true} )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'People', 'thumbnailKey' )
  },
}
