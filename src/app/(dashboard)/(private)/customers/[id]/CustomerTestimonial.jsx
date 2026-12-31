'use client'

import { useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import TextField from '@mui/material/TextField'

import { saveTestimonial } from '@/db/actions/person'

// What they've said about the work. Saved on its own, not with the Edit form.
export default function CustomerTestimonial( {customerId, testimonial} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const saved = testimonial ?? ''
  const [text, setText] = useState( saved )

  function save()
  {
    startTransition( async () => {
      const result = await saveTestimonial( customerId, text ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      setText( result.testimonial ?? '' )
      toast.success( result.testimonial ? 'Testimonial saved' : 'Testimonial removed' )
      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader title='Testimonial' subheader='Feedback from this customer, in their own words' />
      <CardContent className='flex flex-col items-start gap-4'>
        <TextField fullWidth multiline minRows={6} label='Testimonial' value={text} onChange={e => setText( e.target.value )} />
        <Button variant='contained' disabled={isPending || text.trim() === saved} onClick={save}>Save</Button>
      </CardContent>
    </Card>
  )
}
