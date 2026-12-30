import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

import { readProposal } from '@/db/actions/proposal'
import When from '../When'
import MarkSeen from './MarkSeen'
import ProposalActions from './ProposalActions'
import ProposalActivity from './ProposalActivity'
import ProposalPieces from './ProposalPieces'
import ProposalSettings from './ProposalSettings'

export default async function ProposalPage( {params} )
{
  const {id} = await params
  const proposal = await readProposal( id )

  return (
    <div className='flex flex-col gap-6'>
      <MarkSeen id={proposal.id} eventId={proposal.events[0]?.id} />
      <Card>
        <CardContent className='flex flex-wrap items-center justify-between gap-6'>
          <div className='flex flex-col gap-1'>
            <div className='flex items-center gap-3'>
              <Typography variant='h4' className='[overflow-wrap:anywhere]'>{proposal.title}</Typography>
              {!proposal.linkEnabled && <Chip size='small' variant='tonal' color='secondary' label='Link off' />}
            </div>
            <Typography color='text.secondary'>
              Created <When at={proposal.createdAt} />{proposal.createdBy && ` by ${proposal.createdBy}`}
            </Typography>
          </div>
          <ProposalActions proposal={proposal} />
        </CardContent>
      </Card>
      <ProposalPieces proposal={proposal} />
      <ProposalSettings proposal={proposal} />
      <ProposalActivity events={proposal.events} />
    </div>
  )
}
