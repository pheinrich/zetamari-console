'use server'

import { notFound, unauthorized } from 'next/navigation'

import { Op, Sequelize } from 'sequelize'

import Person from '@/db/models/Person'
import Proposal, { ProposalEvent } from '@/db/models/Proposal'
import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'
import { checkInclude, checkPieces, countNewViews, currentCosts, isRef, newToken, proposalEntries, publicProposal } from '@/libs/proposals'
import { customerDisplayName, customerFullName, personDisplayName } from '@/utils/customerName'
import { proposalConfig } from '@/utils/proposals'

// Proposals, for the console's users. What their clients see and call is in
// proposalClient.js.

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  return session
}

// Runs `work` -> its result with {success}, or {error}
async function attempt( work )
{
  try
  {
    return {success: true, ...await work()}
  }
  catch( error )
  {
    return {error: error.message}
  }
}

// {title, message, customerId, config} as they're saved
function detailsOf( data )
{
  const title = data.title?.trim()

  if( !title )
    throw new Error( 'Give the proposal a title' )

  const config = proposalConfig( data.config )

  checkInclude( config )

  return {title: title.slice( 0, 255 ), message: data.message?.trim() || null, customerId: data.customerId || null, config}
}

async function find( id )
{
  const proposal = await Proposal.findByPk( id )

  if( !proposal )
    throw new Error( 'That proposal no longer exists' )

  return proposal
}

// `gallery` is the Visualizer's lightbox -> {success, id} or {error}
export async function createProposal( data, gallery )
{
  const session = await requireSession()

  return attempt( async () => {
    const details = detailsOf( data )
    const entries = proposalEntries( gallery )
    const costs = await currentCosts( entries )

    checkPieces( entries, costs )

    const proposal = await Proposal.create( {...details, entries, costs, costsAt: new Date(), token: newToken(), createdById: Number( session.user.id )} )

    return {id: proposal.id}
  } )
}

// Every Proposal, newest first, with how often it's been shared and viewed,
// and viewed since its page was last opened in the console (`newViews`)
export async function readProposals()
{
  await requireSession()

  const [proposals, events, newViews] = await Promise.all( [
    Proposal.findAll( {attributes: ['id', 'title', 'linkEnabled', 'createdAt', 'entries'], include: [{model: Person, as: 'Customer'}], order: [['id', 'DESC']]} ),
    ProposalEvent.findAll( {
      attributes: ['proposalId', 'type', [Sequelize.fn( 'COUNT', Sequelize.col( 'id' ) ), 'count'], [Sequelize.fn( 'MAX', Sequelize.col( 'at' ) ), 'last']],
      group: ['proposalId', 'type'],
      raw: true,
    } ),
    countNewViews( {attributes: ['proposalId'], group: ['proposalId']} ),
  ] )

  const of = (id, type) => {
    const e = events.find( e => e.proposalId === id && e.type === type )

    return {count: Number( e?.count ?? 0 ), last: e?.last ? new Date( e.last ).toISOString() : null}
  }

  return proposals.map( p => ({
    id: p.id,
    title: p.title,
    linkEnabled: p.linkEnabled,
    createdAt: p.createdAt.toISOString(),
    pieceCount: p.entries.length,
    customer: p.Customer ? {id: p.Customer.id, name: customerDisplayName( p.Customer )} : null,
    shares: of( p.id, 'share' ),
    views: of( p.id, 'view' ),
    newViews: Number( newViews.find( v => v.proposalId === p.id )?.count ?? 0 ),
  }) )
}

// One Proposal: its settings, what its client sees (`shown`) and its
// events, newest first
export async function readProposal( id )
{
  await requireSession()

  const proposal = await Proposal.findByPk( id, {include: [
    {model: Person, as: 'Customer'},
    {model: Person, as: 'CreatedBy'},
    {model: ProposalEvent, as: 'Events', separate: true, order: [['id', 'DESC']], include: [{model: Person, as: 'Person'}]},
  ]} )

  if( !proposal )
    notFound()

  const {Customer: customer, CreatedBy: createdBy, Events: events} = proposal
  const shares = new Map( events.filter( e => e.type === 'share' ).map( e => [e.ref, e] ) )

  return {
    id: proposal.id,
    token: proposal.token,
    title: proposal.title,
    message: proposal.message,
    linkEnabled: proposal.linkEnabled,
    config: proposalConfig( proposal.config ),
    customer: customer ? {id: customer.id, label: customerFullName( customer ), email: customer.email} : null,
    createdBy: createdBy ? personDisplayName( createdBy ) : null,
    createdAt: proposal.createdAt.toISOString(),
    costsAt: proposal.costsAt.toISOString(),
    shown: publicProposal( proposal ),
    events: events.map( e => ({
      id: e.id,
      type: e.type,
      at: e.at.toISOString(),
      method: e.method,
      recipient: e.type === 'view' ? shares.get( e.ref )?.recipient ?? null : e.recipient,
      person: e.Person ? personDisplayName( e.Person ) : null,
      visitor: e.visitor,
      device: e.device,
    }) ),
  }
}

// Its page has shown its events up to `eventId`. Never goes back, should an
// older page say so late -> {changed}
export async function markProposalSeen( id, eventId )
{
  await requireSession()

  if( !Number.isInteger( id ) || !Number.isInteger( eventId ) )
    return {changed: false}

  const [count] = await Proposal.update( {seenEventId: eventId}, {
    where: {id, seenEventId: {[Op.or]: [null, {[Op.lt]: eventId}]}},
    silent: true,   // not a change to the Proposal itself
  } )

  return {changed: count > 0}
}

// Its pieces, to open in the Visualizer -> {id, title, entries} or null
export async function readProposalEntries( id )
{
  await requireSession()

  const proposal = await Proposal.findByPk( id, {attributes: ['id', 'title', 'entries']} )

  return proposal && {id: proposal.id, title: proposal.title, entries: proposal.entries}
}

export async function updateProposal( id, data )
{
  await requireSession()

  return attempt( async () => {
    await (await find( id )).update( detailsOf( data ) )
  } )
}

// Saves a change to a Proposal along with the event that records it
const updateWithEvent = (proposal, changes, type, session) => sequelize.transaction( async transaction => {
  await proposal.update( changes, {transaction} )
  await ProposalEvent.create( {proposalId: proposal.id, type, personId: Number( session.user.id )}, {transaction} )
} )

// Turns its link off, or on again
export async function setProposalLink( id, linkEnabled )
{
  const session = await requireSession()

  return attempt( async () => {
    const proposal = await find( id )
    const on = Boolean( linkEnabled )

    // Already so, from another tab: nothing to record
    if( proposal.linkEnabled !== on )
      await updateWithEvent( proposal, {linkEnabled: on}, on ? 'linkOn' : 'linkOff', session )
  } )
}

// Replaces its pieces with the lightbox's, at current costs. Without a
// `gallery`, only brings its figures up to current costs.
export async function updateProposalPieces( id, gallery = null )
{
  const session = await requireSession()

  return attempt( async () => {
    const proposal = await find( id )
    const entries = gallery ? proposalEntries( gallery ) : proposal.entries
    const costs = await currentCosts( entries )

    checkPieces( entries, costs )

    const changes = {entries, costs, costsAt: new Date()}

    if( gallery )
      await updateWithEvent( proposal, changes, 'pieces', session )
    else
      await proposal.update( changes )
  } )
}

// Records a share: `ref` tags the link that was copied or emailed
export async function recordProposalShare( id, {ref, method, recipient} )
{
  const session = await requireSession()

  return attempt( async () => {
    if( !isRef( ref ) || !['copy', 'email'].includes( method ) )
      throw new Error( 'That share couldn\'t be recorded' )

    await find( id )
    await ProposalEvent.create( {proposalId: id, type: 'share', ref, method, recipient: recipient?.trim().slice( 0, 255 ) || null, personId: Number( session.user.id )} )
  } )
}

export async function deleteProposal( id )
{
  await requireSession()

  return attempt( async () => {
    await Proposal.destroy( {where: {id}} )
  } )
}
