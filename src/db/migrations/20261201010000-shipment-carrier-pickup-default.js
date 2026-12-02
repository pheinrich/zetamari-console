'use strict'

/*
 * A new Shipment whose carrier comes from its Channel Order's shipping
 * method now starts as a carrier pickup. Shipments made before that, with
 * a carrier but no transport mode, get the same - otherwise they can't
 * get past Paperwork until someone picks one.
 */
module.exports = {
  async up( queryInterface )
  {
    await queryInterface.sequelize.query(
      "UPDATE Shipments SET transportMode = 'carrier pickup' WHERE transportMode IS NULL AND carrier IS NOT NULL AND carrier <> ''"
    )
  },

  // Which rows were filled in isn't recorded, so there's nothing to undo
  async down() {},
}
