'use client'

import { useState, useTransition } from 'react'

import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Typography from '@mui/material/Typography'

import { saveTestimonial } from '@/db/actions/person'
import { cleanRichText } from '@/utils/richText'

const RichTextEditor = dynamic( () => import( '@/components/RichTextEditor' ), {ssr: false, loading: () => <Typography color='text.secondary'>Loading...</Typography>} )

// Cleaned first, so the same text always compares the same
const asText = doc => JSON.stringify( cleanRichText( doc ) )

// What they've said about the work. Saved on its own, not with the Edit form.
export default function CustomerTestimonial( {customerId, testimonial} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [doc, setDoc] = useState( testimonial )

  function save()
  {
    startTransition( async () => {
      const result = await saveTestimonial( customerId, doc ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( result.testimonial ? 'Testimonial saved' : 'Testimonial removed' )
      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader title='Testimonial' subheader='Feedback from this customer, in their own words' />
      <CardContent className='flex flex-col gap-4'>
        <RichTextEditor value={testimonial} onChange={setDoc} label='Testimonial' />
        <Button className='self-start' variant='contained' disabled={isPending || asText( doc ) === asText( testimonial )} onClick={save}>Save</Button>
      </CardContent>
    </Card>
  )
}
