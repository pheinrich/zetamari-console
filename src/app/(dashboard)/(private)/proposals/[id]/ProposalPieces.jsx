'use client'

import { useTransition } from 'react'

import { useRouter } from 'next/navigation'

import { toast } from 'react-toastify'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardHeader from '@mui/material/CardHeader'

import { useConfirm } from '@/contexts/confirmContext'
import { updateProposalPieces } from '@/db/actions/proposal'
import tableStyles from '@core/styles/table.module.css'
import MirrorView from '../../calculator/MirrorView'
import When from '../When'

const NO_IMAGE_REF = {current: null}

// What the client sees of each piece, at the costs the Proposal keeps
export default function ProposalPieces( {proposal} )
{
  const router = useRouter()
  const confirm = useConfirm()
  const [isPending, startTransition] = useTransition()
  const {pieces} = proposal.shown
  const values = pieces[0]?.values ?? []

  async function updateCosts()
  {
    if( !await confirm( 'Work out this proposal\'s weights and prices again from today\'s costs and shapes? Anyone who has the link will see the new figures.', {confirmText: 'Update'} ) )
      return

    startTransition( async () => {
      const result = await updateProposalPieces( proposal.id ).catch( error => ({error: error.message}) )

      if( result.error )
        return toast.error( result.error )

      toast.success( 'Figures updated' )
      router.refresh()
    } )
  }

  return (
    <Card>
      <CardHeader
        title='Pieces'
        subheader={<>What the client sees, using costs from <When at={proposal.costsAt} /></>}
        action={<Button size='small' disabled={isPending} onClick={updateCosts} startIcon={<i className='ri-refresh-line' />}>Use today&apos;s costs</Button>}
      />
      <div className='overflow-x-auto'>
        <table className={tableStyles.table}>
          <thead>
            <tr>
              <th />
              <th>Name</th>
              <th>Size</th>
              {values.map( v => <th key={v.key}>{v.label}</th> )}
            </tr>
          </thead>
          <tbody>
            {pieces.map( p => (
              <tr key={p.id}>
                <td className='plb-2'><MirrorView mirror={p.mirror} settings={{...p.settings, showDims: 0}} imageRef={NO_IMAGE_REF} size={56} /></td>
                <td className='whitespace-normal'>{p.label}</td>
                <td className='whitespace-nowrap'>{Number( p.width.toFixed( 2 ) )}&rdquo; × {Number( p.height.toFixed( 2 ) )}&rdquo;</td>
                {p.values.map( v => <td key={v.key} className='whitespace-nowrap'>{v.value}</td> )}
              </tr>
            ) )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
