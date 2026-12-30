import Typography from '@mui/material/Typography'

import Logo from '@components/layout/shared/Logo'
import { proposalByToken, publicProposal } from '@/libs/proposals'
import ProposalView from './ProposalView'

// A Proposal, as its client sees it. Open to anyone with its link: only
// what publicProposal() returns may be passed on from here.

export async function generateMetadata( {params} )
{
  const proposal = await proposalByToken( (await params).token )

  return {
    title: proposal ? `${proposal.title} - Zetamari` : 'Zetamari',
    description: 'A proposal from Zetamari Mosaic Artworks',
    robots: {index: false, follow: false},
    referrer: 'same-origin',   // keeps the link from other sites
  }
}

export default async function ProposalClientPage( {params, searchParams} )
{
  const {token} = await params
  const {s} = await searchParams
  const proposal = await proposalByToken( token )

  if( !proposal )
    return (
      <main className='flex flex-col items-center justify-center gap-6 min-bs-[100dvh] p-6 text-center'>
        <Logo />
        <Typography variant='h5'>This proposal is no longer available</Typography>
        <Typography>Please ask Zetamari for a new link.</Typography>
      </main>
    )

  return <ProposalView token={token} shareRef={typeof s === 'string' ? s : null} proposal={publicProposal( proposal )} />
}
