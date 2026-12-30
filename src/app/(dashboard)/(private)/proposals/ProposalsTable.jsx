'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import Button from '@mui/material/Button'
import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import Typography from '@mui/material/Typography'

import { SortHeader, useSort } from '@/components/sortable'
import tableStyles from '@core/styles/table.module.css'
import When from './When'

const SORTS = {
  title: p => p.title,
  client: p => p.customer?.name,
  pieces: p => p.pieceCount,
  created: p => p.createdAt,
  shared: p => p.shares.last,
  views: p => p.views.count,
  viewed: p => p.views.last,
}

export default function ProposalsTable( {proposals} )
{
  const router = useRouter()
  const {sorted, sort, onSort} = useSort( proposals, SORTS, {id: 'created', desc: true} )
  const header = (id, text) => <SortHeader id={id} sort={sort} onSort={onSort}>{text}</SortHeader>

  return (
    <Card>
      <CardHeader
        title='Proposals'
        action={<Button component={Link} href='/calculator' variant='outlined' startIcon={<i className='ri-ruler-2-line' />}>New from Visualizer</Button>}
      />
      {!proposals.length ? (
        <CardContent>
          <Typography color='text.secondary'>None yet. Add pieces to the Visualizer&apos;s lightbox, then choose Create Proposal there.</Typography>
        </CardContent>
      ) : (
        <div className='overflow-x-auto'>
          <table className={tableStyles.table}>
            <thead>
              <tr>
                {header( 'title', 'Title' )}
                {header( 'client', 'Client' )}
                {header( 'pieces', 'Pieces' )}
                {header( 'created', 'Created' )}
                {header( 'shared', 'Last shared' )}
                {header( 'views', 'Views' )}
                {header( 'viewed', 'Last viewed' )}
              </tr>
            </thead>
            <tbody>
              {sorted.map( p => (
                <tr key={p.id} className='cursor-pointer hover:bg-actionHover' onClick={e => !e.target.closest( 'a' ) && router.push( `/proposals/${p.id}` )}>
                  <td>
                    <div className='flex items-center gap-2'>
                      <Link href={`/proposals/${p.id}`}>{p.title}</Link>
                      {!p.linkEnabled && <Chip size='small' variant='tonal' color='secondary' label='Link off' />}
                    </div>
                  </td>
                  <td>{p.customer ? <Link href={`/customers/${p.customer.id}`}>{p.customer.name}</Link> : '—'}</td>
                  <td>{p.pieceCount}</td>
                  <td><When at={p.createdAt} /></td>
                  <td>{p.shares.last ? <When at={p.shares.last} /> : 'Not yet'}</td>
                  <td>
                    <div className='flex items-center gap-2'>
                      {p.views.count}
                      {p.newViews > 0 && <Chip size='small' color='error' label={`${p.newViews} new`} />}
                    </div>
                  </td>
                  <td><When at={p.views.last} /></td>
                </tr>
              ) )}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
