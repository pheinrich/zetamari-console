import { randomBytes } from 'crypto'

import { Op, Sequelize } from 'sequelize'

import { computeAreaStats, computeVisualizerStats, CONFIGURATIONS, INCLUDE_PRESETS, MATERIAL_ROWS, presetInclude, PRICING_ROWS, sumRows, sumWeightRows, formatAreaFt2, formatWeightLb } from '@/app/(dashboard)/(private)/calculator/configurationCost'
import { DEFAULT_SETTINGS } from '@/app/(dashboard)/(private)/calculator/mirrorSettings'
import { labelForEntry, resolveEntryMirror } from '@/app/(dashboard)/(private)/calculator/resolveEntryMirror'
import Contour from '@/db/models/Contour'
import '@/db/models/ShapeType'
import CostFactor from '@/db/models/CostFactor'
import Proposal, { ProposalEvent } from '@/db/models/Proposal'
import Settings from '@/db/models/Settings'
import { constrainedHeight, constrainedWidth } from '@/utils/constrainedShape'
import { clientChoices, PRICE_LEVELS, PROPOSAL_VALUES, proposalConfig } from '@/utils/proposals'
import { cleanRichText, richTextLength } from '@/utils/richText'

// Proposals: Visualizer lightboxes shared with clients by a link (see
// CONTEXT.md). What a client's browser gets is made here, by
// publicProposal() alone: finished shapes and the values its config turns
// on, already formatted. Everything they come from - rates, markup, cost of
// goods, the customer, the lightbox's own what-if numbers - stays here,
// which is why a client's change of size or configuration is worked out here
// as well.
//
// A Proposal keeps the contours, settings and cost factors its figures are
// made from, so that one a client has been sent doesn't change when those
// do, only when someone updates it.

export const MAX_PIECES = 60
const MAX_NOTES = 10_000   // characters
const MAX_SIZE = 110   // inches: what the preview can show

export const newToken = () => randomBytes( 18 ).toString( 'base64url' )

const number = value => value !== null && value !== undefined && value !== '' && Number.isFinite( Number( value ) ) ? Number( value ) : undefined

const isMap = value => value && typeof value === 'object' && !Array.isArray( value ) ? value : {}

// The lightbox's entries as a Proposal keeps them. Throws an Error a person
// can read.
export function proposalEntries( gallery )
{
  if( !Array.isArray( gallery ) || !gallery.length )
    throw new Error( 'Add something to the lightbox first' )

  if( gallery.length > MAX_PIECES )
    throw new Error( `A proposal can have up to ${MAX_PIECES} pieces` )

  return gallery.map( (e, i) => ({
    id: `p${i + 1}`,
    label: String( e.label ?? '' ).slice( 0, 200 ),
    outsideId: number( e.outsideId ),
    insideId: number( e.insideId ),
    rabbetId: number( e.rabbetId ),
    width: number( e.width ),
    height: number( e.height ),
    border: number( e.border ),
    settings: {...DEFAULT_SETTINGS, ...isMap( e.settings )},
    preset: e.preset,
    include: e.include,
    pricingOverrides: isMap( e.pricingOverrides ),
    weightOverrides: isMap( e.weightOverrides ),
    notes: notesOf( e ),
  }) )
}

function notesOf( entry )
{
  const notes = cleanRichText( entry.notes )

  if( richTextLength( notes ) > MAX_NOTES )
    throw new Error( `The notes for "${labelForEntry( entry )}" are too long: up to ${MAX_NOTES.toLocaleString( 'en-US' )} characters` )

  return notes
}

// What the entries' figures are made from, as it is now
export async function currentCosts( entries )
{
  const ids = [...new Set( entries.flatMap( e => [e.outsideId, e.insideId, e.rabbetId] ).filter( Boolean ) )]

  const [contours, settings, factors] = await Promise.all( [
    Contour.findAll( {where: {id: ids}, include: [{association: 'shape'}]} ),
    Settings.findOne(),
    CostFactor.findAll( {order: [['id', 'ASC']]} ),
  ] )

  return {contours: contours.map( c => c.toJSON() ), settings: settings?.toJSON() ?? {}, factors: factors.map( f => f.toJSON() )}
}

// Throws when a piece can't be drawn, so nobody sends a client a gap
export function checkPieces( entries, costs )
{
  const broken = entries.find( e => !resolveEntryMirror( e, costs.contours ) )

  if( broken )
    throw new Error( `"${labelForEntry( broken )}" can't be drawn - fix or remove it first` )
}

export const checkInclude = config => {
  if( !INCLUDE_PRESETS.some( p => p.key === config.include ) )
    throw new Error( 'Choose what weight and price include' )
}

export function publicProposal( proposal )
{
  const config = proposalConfig( proposal.config )

  return {
    title: proposal.title,
    message: proposal.message,
    dimensions: config.dimensions,
    controls: config.controls,
    configurations: configurationsFor( config ),
    choosePrice: clientChoices( config ).price,
    pieces: proposal.entries.map( e => publicPiece( e, proposal.costs, config ) ).filter( Boolean ),
  }
}

// The configurations a client can choose from: the real ones, and whichever
// the Proposal has if that's all of it or nothing
const configurationsFor = config => clientChoices( config ).configuration
  ? INCLUDE_PRESETS.filter( p => p.key === config.include || CONFIGURATIONS.some( c => c.key === p.key ) ).map( ({key, label}) => ({key, label}) )
  : []

// One piece as a client may see it, or null if it can't be drawn
function publicPiece( entry, costs, config, configuration = config.include )
{
  const mirror = resolveEntryMirror( entry, costs.contours )

  if( !mirror )
    return null

  const outside = costs.contours.find( c => c.id === entry.outsideId )
  const {showBack, showDims, showGlass, zoom} = {...DEFAULT_SETTINGS, ...entry.settings}

  return {
    id: entry.id,
    label: labelForEntry( entry ),
    width: entry.width,
    height: entry.height,
    border: entry.border,

    // What the size inputs need to know of its contours
    shape: outside?.svgData ? null : {key: outside?.shape?.key, name: outside?.shape?.name},
    hasInside: Boolean( entry.insideId ),
    settings: {showBack, showDims, showGlass, zoom},
    mirror: drawing( mirror ),
    configuration: config.values.configuration ? {key: configuration, label: INCLUDE_PRESETS.find( p => p.key === configuration )?.label} : null,
    values: valuesOf( entry, mirror, costs, config, configuration ),
    notes: config.values.notes ? entry.notes ?? null : null,
  }
}

// Only what MirrorView draws: its areas are left out, as they may be turned off
function drawing( {outside, inside, glass, rabbet, border} )
{
  const dims = d => d && {top: d.top, right: d.right, bottom: d.bottom, left: d.left, width: d.width, height: d.height, center: d.center}

  return {
    outside: {data: outside.data, dims: dims( outside.dims )},
    inside: {data: inside?.data ?? '', dims: dims( inside?.dims )},
    glass: {data: glass?.data ?? '', dims: dims( glass?.dims )},
    rabbet: {data: rabbet?.data ?? ''},
    border: {fixed: border?.fixed, max: {distance: border?.max?.distance}, min: {distance: border?.min?.distance}},
  }
}

// [{key, label, value}], only those turned on. A price that can be switched
// has both `prices` ({wholesale, retail}).
function valuesOf( entry, mirror, costs, config, configuration )
{
  const contour = id => costs.contours.find( c => c.id === id )
  const stats = computeVisualizerStats( entry, contour( entry.outsideId ), contour( entry.insideId ), contour( entry.rabbetId ), costs.settings, costs.factors, entry.pricingOverrides, entry.weightOverrides )
  const areas = computeAreaStats( mirror, stats.computed )
  const include = presetInclude( configuration )
  const price = level => sumRows( PRICING_ROWS, stats.rowsByKey, include ).totals[level].toLocaleString( 'en-US', {style: 'currency', currency: 'USD'} )

  const texts = {
    mosaicArea: () => formatAreaFt2( areas.mosaicSurface ),
    mirrorArea: () => formatAreaFt2( areas.visibleMirror ),
    weight: () => formatWeightLb( sumWeightRows( MATERIAL_ROWS, stats.weight, include ) ),
    price: () => price( config.priceLevel ),
  }

  return PROPOSAL_VALUES.filter( v => config.values[v.key] ).map( ({key, label}) => ({
    key,
    label,
    value: texts[key](),
    ...(key === 'price' && clientChoices( config ).price && {prices: Object.fromEntries( PRICE_LEVELS.map( l => [l.key, price( l.key )] ) )}),
  }) )
}

// The Proposal a link is for, or null when there's none or its link is off
export async function proposalByToken( token )
{
  return typeof token === 'string' && /^[\w-]{20,32}$/.test( token ) ? Proposal.findOne( {where: {token, linkEnabled: true}} ) : null
}

// A client trying one of its pieces another way -> the piece. Nothing is
// saved. Only what its config lets them change is taken from `change`
// ({width, height, border, configuration}). Throws an Error they can read.
export function changedPiece( proposal, pieceId, change )
{
  const config = proposalConfig( proposal.config )
  const saved = proposal.entries.find( e => e.id === pieceId )

  if( !saved )
    throw new Error( 'That piece is no longer in this proposal' )

  const entry = {...saved}

  for( const key of ['width', 'height', 'border'] )
    if( config.dimensions[key] )
      entry[key] = number( change?.[key] )

  const outside = proposal.costs.contours.find( c => c.id === entry.outsideId )
  const shapeKey = outside?.svgData ? undefined : outside?.shape?.key

  if( config.dimensions.width )
    entry.height = constrainedHeight( entry.width, shapeKey ) ?? entry.height
  else if( config.dimensions.height )
    entry.width = constrainedWidth( entry.height, shapeKey ) ?? entry.width

  if( ![entry.width, entry.height].every( n => n >= 1 && n <= MAX_SIZE ) )
    throw new Error( `Width and height can be from 1 to ${MAX_SIZE} inches` )

  if( !(entry.border >= 0 && entry.border <= MAX_SIZE) )
    throw new Error( 'That border won\'t work' )

  const mirror = resolveEntryMirror( entry, proposal.costs.contours )

  // Too wide a border leaves no mirror
  if( !mirror || (!mirror.inside?.dims && resolveEntryMirror( saved, proposal.costs.contours )?.inside?.dims) )
    throw new Error( 'That size won\'t work for this shape - try a narrower border' )

  const configuration = configurationsFor( config ).find( c => c.key === change?.configuration )?.key

  return publicPiece( entry, proposal.costs, config, configuration )
}

const SAME_VISIT_MINUTES = 30
const MAX_VIEWS_PER_DAY = 500   // a link can be anywhere: don't let it fill the database

// Records that a client opened it, once per visit to each share's link.
// `ref` is the tag of the share whose link they followed.
export async function recordView( proposal, {ref, visitor, userAgent} )
{
  const id = /^[\w-]{8,36}$/.test( visitor ?? '' ) ? visitor : null
  const since = minutes => new Date( Date.now() - minutes * 60_000 )
  const recent = (await ProposalEvent.findAll( {where: {proposalId: proposal.id, type: 'view'}, attributes: ['at', 'visitor', 'ref'], order: [['id', 'DESC']], limit: MAX_VIEWS_PER_DAY, raw: true} )).filter( e => e.at > since( 24 * 60 ) )

  const shared = isRef( ref ) && await ProposalEvent.count( {where: {proposalId: proposal.id, type: 'share', ref}} ) ? ref : null

  if( recent.length >= MAX_VIEWS_PER_DAY || (id && recent.some( e => e.visitor === id && e.ref === shared && e.at > since( SAME_VISIT_MINUTES ) )) )
    return false

  await ProposalEvent.create( {proposalId: proposal.id, type: 'view', ref: shared, visitor: id, device: deviceOf( userAgent )} )

  return true
}

// Counts client views the console hasn't shown yet: those since each
// Proposal's page was last opened there, by anyone. `options` are count()'s.
export const countNewViews = options => ProposalEvent.count( {
  where: {type: 'view', id: {[Op.gt]: Sequelize.fn( 'COALESCE', Sequelize.col( 'Proposal.seenEventId' ), 0 )}},
  include: [{model: Proposal, attributes: [], required: true}],
  ...options,
} )

export const isRef = ref => typeof ref === 'string' && /^[a-z0-9]{6,16}$/.test( ref )

// "Safari on iPhone", as near as a browser's user agent says
export function deviceOf( userAgent )
{
  const ua = userAgent ?? ''
  const pick = list => list.find( ([, pattern]) => pattern.test( ua ) )?.[0]
  const browser = pick( [['Edge', /Edg/], ['Firefox', /Firefox|FxiOS/], ['Chrome', /Chrome|CriOS/], ['Safari', /Safari/]] )
  const system = pick( [['iPhone', /iPhone/], ['iPad', /iPad/], ['Android', /Android/], ['Windows', /Windows/], ['Mac', /Mac OS X|Macintosh/], ['Linux', /Linux/]] )

  return [browser, system].filter( Boolean ).join( ' on ' ) || null
}
