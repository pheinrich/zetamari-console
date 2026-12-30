import Box from '@mui/material/Box'

import { isSafeLink } from '@/utils/richText'

// How rich text looks, here and while it's typed in RichTextEditor
export const RICH_TEXT_SX = {
  overflowWrap: 'anywhere',
  '& p': {margin: 0, minBlockSize: '1.5em'},
  '& p + p, & ul, & ol': {marginBlockStart: 2},
  '& ul, & ol': {marginBlockEnd: 2, paddingInlineStart: 6},
  '& ul': {listStyle: 'disc'},
  '& ol': {listStyle: 'decimal'},
  '& li > ul, & li > ol': {marginBlock: 0},
  '& a': {color: 'primary.main', textDecoration: 'underline'},
}

const TAGS = {paragraph: 'p', bulletList: 'ul', orderedList: 'ol', listItem: 'li', bold: 'strong', italic: 'em', underline: 'u'}

// Shows text made with RichTextEditor, without loading the editor. `doc` is
// as utils/richText.js keeps it.
export default function RichText( {doc} )
{
  return doc ? <Box sx={RICH_TEXT_SX}>{drawAll( doc.content )}</Box> : null
}

const drawAll = nodes => nodes?.map( (node, i) => <Node key={i} node={node} /> )

function Node( {node} )
{
  if( node.type === 'text' )
    return (node.marks ?? []).reduce( (inner, mark) => {
      if( mark.type === 'link' )
        return isSafeLink( mark.attrs?.href ) ? <a href={mark.attrs.href} target='_blank' rel='noopener noreferrer nofollow'>{inner}</a> : inner

      const Mark = TAGS[mark.type]

      return Mark ? <Mark>{inner}</Mark> : inner
    }, node.text )

  if( node.type === 'hardBreak' )
    return <br />

  const Tag = TAGS[node.type]

  return Tag ? <Tag start={node.type === 'orderedList' ? node.attrs?.start : undefined}>{drawAll( node.content )}</Tag> : null
}
