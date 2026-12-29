'use strict'

/*
 * The QuickBooks invoice a class seat entered by hand is billed on, found
 * by asking QuickBooks (libs/classInvoices.js). A seat enrolled from a sale
 * has that sale's documents instead.
 */
module.exports = {
  async up( queryInterface, Sequelize )
  {
    const column = {type: Sequelize.DataTypes.STRING( 32 ), allowNull: true}

    await queryInterface.addColumn( 'LiveClassAttendees', 'qboInvoiceId', column )
    await queryInterface.addColumn( 'LiveClassAttendees', 'qboInvoiceNumber', column )
  },

  async down( queryInterface )
  {
    await queryInterface.removeColumn( 'LiveClassAttendees', 'qboInvoiceNumber' )
    await queryInterface.removeColumn( 'LiveClassAttendees', 'qboInvoiceId' )
  },
}
