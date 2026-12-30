import { readProposals } from '@/db/actions/proposal'
import ProposalsTable from './ProposalsTable'

// Visualizer lightboxes shared with clients - see CONTEXT.md's Proposal
export default async function ProposalsPage()
{
  return <ProposalsTable proposals={await readProposals()} />
}
