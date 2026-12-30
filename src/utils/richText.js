// Rich text is kept as TipTap's JSON document, never as HTML: cleanRichText()
// keeps only what's listed here, and components/RichText.jsx draws only
// that, so nothing typed or pasted can put markup of its own on a page.

const MARKS = ['bold', 'italic', 'underline']

const BLOCKS = {
  doc: ['paragraph', 'bulletList', 'orderedList'],
  paragraph: ['text', 'hardBreak'],
  bulletList: ['listItem'],
  orderedList: ['listItem'],
  listItem: ['paragraph', 'bulletList', 'orderedList'],
}

const MAX_DEPTH = 12

export const isSafeLink = href => typeof href === 'string' && /^(https?:\/\/|mailto:|tel:)/i.test( href )

export const richTextLength = node => node?.type === 'text' ? node.text.length : (node?.content ?? []).reduce( (n, child) => n + richTextLength( child ), 0 )

// The document with anything unknown left out, or null if it has no text
export function cleanRichText( doc )
{
  if( doc?.type !== 'doc' )
    return null

  const cleaned = cleanNode( doc, 0 )

  // Not the blank lines at its end
  while( cleaned.content.length && !richTextLength( cleaned.content.at( -1 ) ) )
    cleaned.content.pop()

  return hasText( cleaned ) ? cleaned : null
}

const hasText = node => node.type === 'text' ? Boolean( node.text.trim() ) : (node.content ?? []).some( hasText )

function cleanNode( node, depth )
{
  if( node.type === 'hardBreak' )
    return {type: 'hardBreak'}

  if( node.type === 'text' )
  {
    const marks = (Array.isArray( node.marks ) ? node.marks : []).flatMap( m => {
      if( m?.type === 'link' )
        return isSafeLink( m.attrs?.href ) ? [{type: 'link', attrs: {href: m.attrs.href}}] : []

      return MARKS.includes( m?.type ) ? [{type: m.type}] : []
    } )

    return {type: 'text', text: node.text, ...(marks.length && {marks})}
  }

  const allowed = child => BLOCKS[node.type].includes( child?.type ) && (child.type !== 'text' || (typeof child.text === 'string' && child.text !== ''))
  const content = depth < MAX_DEPTH && Array.isArray( node.content ) ? node.content.filter( allowed ).map( child => cleanNode( child, depth + 1 ) ) : []
  const start = node.type === 'orderedList' && Number.isInteger( node.attrs?.start ) ? node.attrs.start : 1

  return {type: node.type, ...(start !== 1 && {attrs: {start}}), content}
}
