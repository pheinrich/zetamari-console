'use client'

import { useEffect, useState } from 'react'

import Autocomplete from '@mui/material/Autocomplete'
import Checkbox from '@mui/material/Checkbox'
import FormControlLabel from '@mui/material/FormControlLabel'
import MenuItem from '@mui/material/MenuItem'
import TextField from '@mui/material/TextField'
import Typography from '@mui/material/Typography'

import { searchCustomers } from '@/db/actions/channelOrder'
import { clientChoices, PRICE_LEVELS, PROPOSAL_CHOICES, PROPOSAL_CONTROLS, PROPOSAL_DIMENSIONS, PROPOSAL_SHOWN } from '@/utils/proposals'
import { CONFIGURATIONS, INCLUDE_PRESETS } from '../calculator/configurationCost'

// A Proposal's settings, for making one and for editing it: `value` is
// {title, customer: {id, label} or null, message, config}.
export default function ProposalFields( {value, onChange} )
{
  const {config} = value
  const [search, setSearch] = useState( '' )
  const [found, setFound] = useState( [] )

  const set = partial => onChange( {...value, ...partial} )
  const setConfig = partial => set( {config: {...config, ...partial}} )

  // Search the Address Book as the client box is typed into
  useEffect( () => {
    if( search.trim().length < 2 )
      return setFound( [] )

    const timer = setTimeout( () => searchCustomers( search ).then( setFound, () => setFound( [] ) ), 300 )

    return () => clearTimeout( timer )
  }, [search] )

  // Not in Proposals saved when All or None could be picked
  const configured = CONFIGURATIONS.some( c => c.key === config.include )

  // A choice that does nothing as the rest is set can't be ticked
  const possible = clientChoices( {...config, choices: {configuration: true, price: true}} )

  const checkboxes = (group, list) => list.map( ({key, label}) => (
    <FormControlLabel
      key={key}
      label={label}
      disabled={group === 'choices' && !possible[key]}
      control={<Checkbox size='small' checked={config[group][key]} onChange={e => setConfig( {[group]: {...config[group], [key]: e.target.checked}} )} />}
    />
  ) )

  return (
    <div className='flex flex-col gap-5'>
      <TextField fullWidth required label='Title' value={value.title} onChange={e => set( {title: e.target.value} )} helperText='The client sees this' />
      <Autocomplete
        options={found}
        value={value.customer}
        onChange={(e, customer) => set( {customer} )}
        onInputChange={(e, text, reason) => 'input' === reason && setSearch( text )}
        filterOptions={x => x}
        getOptionLabel={o => o.label}
        getOptionKey={o => o.id}
        isOptionEqualToValue={(o, v) => o.id === v.id}
        noOptionsText={search.trim().length < 2 ? 'Type a name, company or email' : 'Nobody found'}
        renderInput={params => <TextField {...params} label='Client' helperText='From the Address Book, for your records only' />}
      />
      <TextField fullWidth multiline minRows={2} label='Message' value={value.message} onChange={e => set( {message: e.target.value} )} helperText='Shown above the pieces' />

      <div className='grid gap-5 sm:grid-cols-3'>
        <div className='flex flex-col'>
          <Typography className='font-medium' color='text.primary'>Shown with each piece</Typography>
          {checkboxes( 'values', PROPOSAL_SHOWN )}
        </div>
        <div className='flex flex-col'>
          <Typography className='font-medium' color='text.primary'>Preview controls</Typography>
          {checkboxes( 'controls', PROPOSAL_CONTROLS )}
        </div>
        <div className='flex flex-col'>
          <Typography className='font-medium' color='text.primary'>Client can change</Typography>
          {checkboxes( 'dimensions', PROPOSAL_DIMENSIONS )}
          {checkboxes( 'choices', PROPOSAL_CHOICES )}
          <Typography variant='caption' color='text.secondary'>Otherwise read-only. Their changes aren&apos;t saved. Price lets them switch a wholesale price to retail and back.</Typography>
        </div>
      </div>

      <div className='grid gap-5 sm:grid-cols-2'>
        <TextField select fullWidth label='Configuration' helperText={configured ? 'What weight and price include' : `Still "${INCLUDE_PRESETS.find( p => p.key === config.include )?.label}" until you pick one`} value={configured ? config.include : ''} onChange={e => setConfig( {include: e.target.value} )}>
          {CONFIGURATIONS.map( p => <MenuItem key={p.key} value={p.key}>{p.label}</MenuItem> )}
        </TextField>
        <TextField select fullWidth label='Price' value={config.priceLevel} onChange={e => setConfig( {priceLevel: e.target.value} )}>
          {PRICE_LEVELS.map( p => <MenuItem key={p.key} value={p.key}>{p.label}</MenuItem> )}
        </TextField>
      </div>
    </div>
  )
}

// `value` as the actions take it
export const fieldsData = ({title, customer, message, config}) => ({title, customerId: customer?.id ?? null, message, config})
