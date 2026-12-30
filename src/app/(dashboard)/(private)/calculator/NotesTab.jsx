'use client'

import dynamic from 'next/dynamic'

import Typography from '@mui/material/Typography'

const RichTextEditor = dynamic( () => import( '@/components/RichTextEditor' ), {ssr: false, loading: () => <Typography color='text.secondary'>Loading...</Typography>} )

// What's to be said about this piece on a Proposal. `inLightbox`: whether
// it's one of the lightbox's, which are what a Proposal gets.
export default function NotesTab( {notes, onChange, inLightbox} )
{
  return (
    <div className='flex flex-col gap-2 pbs-4'>
      <RichTextEditor value={notes} onChange={onChange} label='Notes' />
      <Typography variant='caption' color='text.secondary'>
        {inLightbox
          ? 'Clients see these notes with this piece on a proposal.'
          : 'Add this piece to the lightbox to put its notes on a proposal. To change the notes of one already there, pick it in the lightbox first.'}
      </Typography>
    </div>
  )
}
