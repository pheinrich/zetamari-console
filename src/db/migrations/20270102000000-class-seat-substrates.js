'use strict'

/*
 * A class seat's substrate - the bare frame (or birdhouse base) its student
 * makes their piece on - with its edge color and color notes, the Order
 * that gets it made, and the substrate its QuickBooks invoice is known to
 * carry (a different one means the invoice needs updating).
 *
 * Also moves bare mirror frames (MSM...) waiting in Design to CNC: their
 * phases are now CNC, Sanding, Glass and Ready (libs/pieceScheduling.js).
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const {DataTypes} = Sequelize
    const reference = model => ({type: DataTypes.INTEGER, allowNull: true, references: {model, key: 'id'}, onDelete: 'SET NULL', onUpdate: 'CASCADE'})

    await queryInterface.addColumn( 'LiveClassAttendees', 'substrateId', reference( 'Products' ) )
    await queryInterface.addColumn( 'LiveClassAttendees', 'substrateColor', {type: DataTypes.ENUM( 'silver', 'gold' ), allowNull: true} )
    await queryInterface.addColumn( 'LiveClassAttendees', 'colorNotes', {type: DataTypes.TEXT, allowNull: true} )
    await queryInterface.addColumn( 'LiveClassAttendees', 'orderId', reference( 'Orders' ) )
    await queryInterface.addColumn( 'LiveClassAttendees', 'billedSubstrateId', reference( 'Products' ) )

    await queryInterface.sequelize.query( `
      UPDATE Pieces JOIN Products ON Products.id = Pieces.productId
      SET Pieces.phase = 'CNC' WHERE Pieces.phase = 'Design' AND Products.sku LIKE 'MSM%'` )
  },

  async down( queryInterface )
  {
    for( const column of ['billedSubstrateId', 'orderId', 'colorNotes', 'substrateColor', 'substrateId'] )
      await queryInterface.removeColumn( 'LiveClassAttendees', column )
  },
}
