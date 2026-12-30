'use client'

import { useMemo, useState } from 'react'

import Card from '@mui/material/Card'
import CardContent from '@mui/material/CardContent'
import CardHeader from '@mui/material/CardHeader'
import Chip from '@mui/material/Chip'
import TablePagination from '@mui/material/TablePagination'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'

import tableStyles from '@core/styles/table.module.css'
import When from '../When'

const PAGE = 10

const KINDS = {
  share: {label: 'Shared', color: 'primary'},
  view: {label: 'Viewed', color: 'success'},
  pieces: {label: 'Changed', color: 'info', text: 'Pieces edited'},
  linkOff: {label: 'Changed', color: 'info', text: 'Link turned off'},
  linkOn: {label: 'Changed', color: 'info', text: 'Link turned on'},
}

const FILTERS = {
  all: () => true,
  share: e => e.type === 'share',
  view: e => e.type === 'view',
  change: e => KINDS[e.type].label === 'Changed',
}

// Each time it was shared, viewed or changed, newest first
export default function ProposalActivity( {events} )
{
  const [filter, setFilter] = useState( 'all' )
  const [page, setPage] = useState( 0 )

  // Browsers numbered in the order they first came
  const visitors = useMemo( () => [...new Set( events.filter( e => e.visitor ).map( e => e.visitor ).reverse() )], [events] )
  const shown = events.filter( FILTERS[filter] )
  const shares = events.filter( FILTERS.share ).length
  const views = events.filter( FILTERS.view ).length

  const text = e => e.type !== 'view'
    ? [KINDS[e.type].text ?? `${e.method === 'email' ? 'Emailed' : 'Link copied'}${e.recipient ? ` for ${e.recipient}` : ''}`, e.person && `by ${e.person}`].filter( Boolean ).join( ' ' )
    : [e.visitor && `Visitor ${visitors.indexOf( e.visitor ) + 1}`, e.device, e.recipient && `from the link for ${e.recipient}`].filter( Boolean ).join( ', ' ) || 'Unknown browser'

  return (
    <Card>
      <CardHeader
        title='Activity'
        subheader={`Shared ${shares} · Viewed ${views}${visitors.length ? `, in ${visitors.length} browser${visitors.length === 1 ? '' : 's'}` : ''}. Visits by signed-in console users aren't counted.`}
        action={events.length > 0 && (
          <ToggleButtonGroup
            exclusive
            size='small'
            color='primary'
            value={filter}
            onChange={(e, value) => {
              if( !value )
                return

              setFilter( value )
              setPage( 0 )
            }}
            aria-label='Activity shown'
          >
            <ToggleButton value='all'>All</ToggleButton>
            <ToggleButton value='share'>Shares</ToggleButton>
            <ToggleButton value='view'>Views</ToggleButton>
            <ToggleButton value='change'>Changes</ToggleButton>
          </ToggleButtonGroup>
        )}
      />
      {!shown.length ? (
        <CardContent><Typography color='text.secondary'>Nothing yet.</Typography></CardContent>
      ) : (
        <>
          <div className='overflow-x-auto'>
            <table className={tableStyles.table}>
              <tbody>
                {shown.slice( page * PAGE, (page + 1) * PAGE ).map( e => (
                  <tr key={e.id}>
                    <td><When at={e.at} /></td>
                    <td><Chip size='small' variant='tonal' color={KINDS[e.type].color} label={KINDS[e.type].label} /></td>
                    <td className='is-full whitespace-normal'>{text( e )}</td>
                  </tr>
                ) )}
              </tbody>
            </table>
          </div>
          {shown.length > PAGE && <TablePagination component='div' count={shown.length} page={page} rowsPerPage={PAGE} rowsPerPageOptions={[PAGE]} onPageChange={(_, p) => setPage( p )} />}
        </>
      )}
    </Card>
  )
}
