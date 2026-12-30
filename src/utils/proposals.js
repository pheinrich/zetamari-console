// What a Proposal lets its client see and change, shared by server and
// browser. Its config is {dimensions, values, controls: {key: on or off},
// include, priceLevel}: `include` is the Visualizer's row preset
// (INCLUDE_PRESETS) that weight and price add up.

export const PROPOSAL_DIMENSIONS = [
  {key: 'width', label: 'Width'},
  {key: 'height', label: 'Height'},
  {key: 'border', label: 'Border'},
]

export const PROPOSAL_VALUES = [
  {key: 'mosaicArea', label: 'Mosaic surface area'},
  {key: 'mirrorArea', label: 'Visible mirror area'},
  {key: 'weight', label: 'Weight'},
  {key: 'price', label: 'Price'},
]

// What can be shown with a piece: its values and its notes
export const PROPOSAL_SHOWN = [...PROPOSAL_VALUES, {key: 'notes', label: 'Notes'}]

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
// default: everything shown, but no dimension to be changed.
export function proposalConfig( given = {} )
{
  return {
    dimensions: flags( PROPOSAL_DIMENSIONS, given?.dimensions, false ),
    values: flags( PROPOSAL_SHOWN, given?.values, true ),
    controls: flags( PROPOSAL_CONTROLS, given?.controls, true ),
    include: typeof given?.include === 'string' ? given.include : 'all',
    priceLevel: PRICE_LEVELS.some( p => p.key === given?.priceLevel ) ? given.priceLevel : 'retail',
  }
}

// The link a client follows; `ref` tags it as one share's
export const proposalPath = (token, ref = null) => `/p/${token}${ref ? `?s=${ref}` : ''}`
