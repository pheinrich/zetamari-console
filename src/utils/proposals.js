// What a Proposal lets its client see and change, shared by server and
// browser. Its config is {dimensions, choices, values, controls: {key: on or
// off}, include, priceLevel}: `include` is the configuration that
// weight and price add up (CONFIGURATIONS, or the Visualizer's 'all' or
// 'none' in Proposals saved when those could be picked).

export const PROPOSAL_DIMENSIONS = [
  {key: 'width', label: 'Width'},
  {key: 'height', label: 'Height'},
  {key: 'border', label: 'Border'},
]

// What else a client may be let choose - see clientChoices()
export const PROPOSAL_CHOICES = [
  {key: 'configuration', label: 'Configuration'},
  {key: 'price', label: 'Price'},
]

export const PROPOSAL_VALUES = [
  {key: 'mosaicArea', label: 'Mosaic surface area'},
  {key: 'mirrorArea', label: 'Visible mirror area'},
  {key: 'weight', label: 'Weight'},
  {key: 'price', label: 'Price'},
]

// What can be shown with a piece: its configuration (the config's
// `include`), its values and its notes
export const PROPOSAL_SHOWN = [{key: 'configuration', label: 'Configuration'}, ...PROPOSAL_VALUES, {key: 'notes', label: 'Notes'}]

// The preview's controls, as MirrorToolbar's `controls` names them
export const PROPOSAL_CONTROLS = [
  {key: 'outsideDims', label: 'Outside dimensions'},
  {key: 'insideDims', label: 'Inside dimensions'},
  {key: 'borderSize', label: 'Border size'},
  {key: 'back', label: 'Front / back'},
  {key: 'glass', label: 'Glass'},
  {key: 'snapshot', label: 'Save a picture'},
  {key: 'zoom', label: 'Zoom'},
]

// Never cost of goods: that isn't for clients
export const PRICE_LEVELS = [
  {key: 'retail', label: 'Retail'},
  {key: 'wholesale', label: 'Wholesale'},
]

const flags = (list, given, fallback) => Object.fromEntries( list.map( ({key}) => [key, typeof given?.[key] === 'boolean' ? given[key] : fallback] ) )

// A whole config from what's given, anything missing or unknown at its
// default: everything shown, but no dimension or configuration to be changed.
// Without `given`, a new Proposal's. One saved before it had a configuration
// or price to choose doesn't gain them: its client has seen it without.
export function proposalConfig( given = null )
{
  const values = flags( PROPOSAL_SHOWN, given?.values, true )
  const choices = flags( PROPOSAL_CHOICES, given?.choices, false )

  if( given )
    values.configuration = given.values?.configuration ?? false
  else
    choices.price = true

  return {
    dimensions: flags( PROPOSAL_DIMENSIONS, given?.dimensions, false ),
    choices,
    values,
    controls: flags( PROPOSAL_CONTROLS, given?.controls, true ),
    include: typeof given?.include === 'string' ? given.include : 'finishedMirror',
    priceLevel: PRICE_LEVELS.some( p => p.key === given?.priceLevel ) ? given.priceLevel : 'retail',
  }
}

// Which choices a client really gets. Only of what they're shown, and only a
// wholesale price can be switched, to retail and back: a retail Proposal
// never lets on that there's another price.
export const clientChoices = ({choices, values, priceLevel}) => ({
  configuration: choices.configuration && values.configuration,
  price: choices.price && values.price && priceLevel === 'wholesale',
})

// The link a client follows; `ref` tags it as one share's
export const proposalPath = (token, ref = null) => `/p/${token}${ref ? `?s=${ref}` : ''}`
