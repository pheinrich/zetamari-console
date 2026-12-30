'use client'

import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'

import Box from '@mui/material/Box'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'

import { RICH_TEXT_SX } from './RichText'

// Only what utils/richText.js keeps. Web addresses become links as they're
// typed or pasted.
const EXTENSIONS = [StarterKit.configure( {
  blockquote: false,
  code: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  strike: false,
  link: {openOnClick: false, defaultProtocol: 'https'},
} )]

const BUTTONS = [
  {name: 'bold', label: 'Bold', icon: 'ri-bold', run: c => c.toggleBold()},
  {name: 'italic', label: 'Italic', icon: 'ri-italic', run: c => c.toggleItalic()},
  {name: 'underline', label: 'Underline', icon: 'ri-underline', run: c => c.toggleUnderline()},
  {name: 'bulletList', label: 'Bulleted list', icon: 'ri-list-unordered', run: c => c.toggleBulletList()},
  {name: 'orderedList', label: 'Numbered list', icon: 'ri-list-ordered', run: c => c.toggleOrderedList()},
]

// A small rich text box. `value` is only its first contents: give it a new
// `key` to show another text. `onChange` gets TipTap's JSON document, or
// null when it's empty. Load it with next/dynamic, as it's large.
export default function RichTextEditor( {value, onChange, label} )
{
  const editor = useEditor( {
    extensions: EXTENSIONS,
    content: value,
    immediatelyRender: false,
    editorProps: {attributes: {'aria-label': label, role: 'textbox', 'aria-multiline': 'true'}},
    onUpdate: ({editor}) => onChange( editor.isEmpty ? null : editor.getJSON() ),
  } )

  const active = useEditorState( {editor, selector: ({editor}) => Object.fromEntries( BUTTONS.map( b => [b.name, Boolean( editor?.isActive( b.name ) )] ) )} )

  if( !editor )
    return null

  return (
    <Box sx={{border: 1, borderColor: 'divider', borderRadius: 1, '&:focus-within': {borderColor: 'primary.main'}}}>
      <Box sx={{borderBlockEnd: 1, borderColor: 'divider', padding: 1}}>
        {BUTTONS.map( b => (
          <Tooltip key={b.name} title={b.label}>
            <IconButton
              size='small'
              aria-label={b.label}
              aria-pressed={active?.[b.name] ?? false}
              color={active?.[b.name] ? 'primary' : 'default'}
              onMouseDown={e => e.preventDefault()}   // keeps the selection
              onClick={() => b.run( editor.chain().focus() ).run()}
            >
              <i className={b.icon} />
            </IconButton>
          </Tooltip>
        ) )}
      </Box>
      <Box sx={{...RICH_TEXT_SX, maxBlockSize: 280, overflowY: 'auto', '& .tiptap': {minBlockSize: 120, padding: 3, outline: 'none'}}}>
        <EditorContent editor={editor} />
      </Box>
    </Box>
  )
}
