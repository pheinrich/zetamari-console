'use strict'

/*
 * People.testimonial becomes rich text, kept as a JSON document (see
 * utils/richText.js). Any plain text already there becomes its paragraphs.
 */
const toDoc = text => ({
  type: 'doc',
  content: text.split( /\r?\n/ ).map( line => ({type: 'paragraph', content: line ? [{type: 'text', text: line}] : []}) ),
})

const textOf = node => {
  if( node.type === 'text' ) return node.text
  if( node.type === 'hardBreak' ) return '\n'

  return (node.content ?? []).map( textOf ).join( node.type === 'paragraph' ? '' : '\n' )
}

async function rewrite( queryInterface, convert )
{
  const [rows] = await queryInterface.sequelize.query( 'SELECT id, testimonial FROM People WHERE testimonial IS NOT NULL' )

  for( const {id, testimonial} of rows )
    await queryInterface.sequelize.query( 'UPDATE People SET testimonial = ? WHERE id = ?', {replacements: [convert( testimonial ), id]} )
}

module.exports = {
  async up( queryInterface, Sequelize )
  {
    await rewrite( queryInterface, text => JSON.stringify( toDoc( text ) ) )
    await queryInterface.changeColumn( 'People', 'testimonial', {type: Sequelize.DataTypes.JSON, allowNull: true} )
  },

  async down( queryInterface, Sequelize )
  {
    await queryInterface.changeColumn( 'People', 'testimonial', {type: Sequelize.DataTypes.TEXT, allowNull: true} )
    await rewrite( queryInterface, json => textOf( JSON.parse( json ) ) )
  },
}
