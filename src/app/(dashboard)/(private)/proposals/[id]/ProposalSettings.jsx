'use client'

import { useState, useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardActions from '@mui/material/CardActions'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'

import { updateProposal } from '@/db/actions/proposal'
import ProposalFields, { fieldsData } from '../ProposalFields'

const valueOf = ({title, customer, message, config}) => ({title, customer, message: message ?? '', config})

export default function ProposalSettings( {proposal} )
{
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [value, setValue] = useState( () => valueOf( proposal ) )
  const changed = JSON.stringify( fieldsData( value ) ) !== JSON.stringify( fieldsData( valueOf( proposal ) ) )

  function save()
  {
    startTransition( async () => {
      const result = await updateProposal( proposal.id, fieldsData( value ) ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Proposal saved' )
      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader title='Settings' subheader='Changes show the next time the link is opened' />
      <CardContent><ProposalFields value={value} onChange={setValue} /></CardContent>
      <CardActions className='justify-end'>
        <Button color='secondary' disabled={!changed || isPending} onClick={() => setValue( valueOf( proposal ) )}>Undo changes</Button>
        <Button variant='contained' disabled={!changed || isPending || !value.title.trim()} onClick={save}>{isPending ? 'Saving...' : 'Save'}</Button>
      </CardActions>
    </Card>
  )
}
