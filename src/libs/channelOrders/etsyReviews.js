import ChannelOrder from '@/db/models/ChannelOrder'
import ChannelSync from '@/db/models/ChannelSync'
import Person from '@/db/models/Person'
import sequelize from '@/db/sequelize'
import { cleanRichText } from '@/utils/richText'
import { etsyConnection, fetchEtsyReviews, fetchEtsyTransaction } from './etsyApi'

// Copies new 5-star Etsy reviews into the testimonials of the customers who
// wrote them, once a day and from Settings. Each review is dealt with once
// (ChannelSync.readThrough), so an entry someone edits or deletes stays that
// way. One whose order has no customer here waits in ChannelSync.missing:
// {transactionId, receiptId, title, writtenAt, text}, and is tried again at
// each check until someone dismisses it.

const CHANNEL = 'etsy'
const STARS = 5
const GAP_MS = 250   // Etsy allows only so many requests a second
const MAX_LOOKUPS = 100   // what fits in a check's 60 seconds; the rest wait for the next

const ENTITIES = {amp: '&', quot: '"', lt: '<', gt: '>', apos: '\'', nbsp: ' '}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// -> {added, waiting}, {skipped} or {error}
export async function syncEtsyReviews()
{
  const {configured, connected} = await etsyConnection()

  if( !configured || !connected )
    return {skipped: true}

  const [sync] = await ChannelSync.findOrCreate( {where: {channel: CHANNEL}, defaults: {enabled: true}} )

  try
  {
    return await check( sync.readThrough )
  }
  catch( error )
  {
    await ChannelSync.update( {error: error.message}, {where: {channel: CHANNEL}} )

    return {error: error.message}
  }
}

async function check( since )
{
  const reviews = (await fetchEtsyReviews( since )).sort( (a, b) => a.created_timestamp - b.created_timestamp )
  const wanted = reviews.filter( r => r.rating === STARS && r.review?.trim() )
  const found = []

  // Cut off between two times, never among reviews written at the same one
  const cutoff = wanted[MAX_LOOKUPS]?.created_timestamp ?? Infinity
  const handled = reviews.filter( r => r.created_timestamp < cutoff )

  for( const review of wanted.filter( r => r.created_timestamp < cutoff ) )
  {
    if( found.length )
      await new Promise( done => setTimeout( done, GAP_MS ) )

    found.push( {transactionId: String( review.transaction_id ), writtenAt: review.created_timestamp * 1000, text: decode( review.review ).trim(), ...await saleOf( review )} )
  }

  return sequelize.transaction( async transaction => {
    const sync = await ChannelSync.findByPk( CHANNEL, {transaction, lock: transaction.LOCK.UPDATE} )

    // Another check got there while this one was asking Etsy
    if( sync.readThrough?.getTime() !== since?.getTime() )
      return {added: 0, waiting: sync.missing?.length ?? 0}

    const pending = [...(sync.missing ?? []), ...found]
    const orders = await ChannelOrder.findAll( {where: {channel: CHANNEL, externalOrderId: pending.map( r => r.receiptId ).filter( Boolean )}, transaction} )
    const customers = new Map( orders.filter( o => o.customerId ).map( o => [o.externalOrderId, o.customerId] ) )
    let added = 0

    for( const review of pending.filter( r => customers.has( r.receiptId ) ) )
    {
      const person = await Person.findByPk( customers.get( review.receiptId ), {transaction, lock: transaction.LOCK.UPDATE} )
      const testimonial = withReview( person.testimonial, review )

      if( testimonial )
      {
        await person.update( {testimonial}, {transaction} )
        added++
      }
    }

    const missing = pending.filter( r => !customers.has( r.receiptId ) )

    await sync.update( {
      missing,
      error: null,
      checkedAt: new Date(),
      readThrough: handled.length ? new Date( handled.at( -1 ).created_timestamp * 1000 ) : since,
    }, {transaction} )

    return {added, waiting: missing.length}
  } )
}

// The order it was part of. Etsy may no longer have the sale, which mustn't
// hold up the reviews after it.
async function saleOf( review )
{
  try
  {
    return await fetchEtsyTransaction( review.transaction_id )
  }
  catch( error )
  {
    if( error.status === 404 )
      return {receiptId: null, title: null}

    throw error
  }
}

// The testimonial with "MMM YYYY (Etsy): ..." added, or null if it has those
// words already. Dated entries are kept newest first, so it goes before the
// first older one, or else at the end.
export function withReview( testimonial, {writtenAt, text} )
{
  const content = testimonial?.content ?? []
  const words = wordsOf( text )
  const have = content.map( p => wordsOf( textOf( p ) ) )

  // The same as one there, or a long one spread over several paragraphs
  if( have.includes( words ) || (words.length > 30 && have.join( '' ).includes( words )) )
    return null

  const [month, year] = new Date( writtenAt ).toLocaleDateString( 'en-US', {timeZone: 'America/Los_Angeles', month: 'short', year: 'numeric'} ).split( ' ' )
  const lines = text.split( /\r?\n/ ).flatMap( (line, i) => [...(i ? [{type: 'hardBreak'}] : []), ...(line ? [{type: 'text', text: line}] : [])] )
  const entry = {type: 'paragraph', content: [{type: 'text', marks: [{type: 'bold'}], text: `${month} ${year} (Etsy): `}, ...lines]}
  const older = content.findIndex( p => (dateOf( p ) ?? Infinity) < Number( year ) * 12 + MONTHS.indexOf( month ) )
  const at = older < 0 ? content.length : older

  return cleanRichText( {type: 'doc', content: [...content.slice( 0, at ), entry, ...content.slice( at )]} )
}

const textOf = node => node.type === 'text' ? node.text : (node.content ?? []).map( textOf ).join( '' )

const LABEL = /^(?:(\w{3})\w? )?(\d{4})(?: \(\w+\))?:/

// The month an entry is labelled with, as a count of months, if it is one
function dateOf( paragraph )
{
  const [, month, year] = textOf( paragraph ).match( LABEL ) ?? []

  return year ? Number( year ) * 12 + Math.max( MONTHS.indexOf( month ), 0 ) : null
}

// Just its words, without the label, for telling whether two are the same
const wordsOf = text => text.replace( LABEL, '' ).toLowerCase().replace( /[^\p{L}\p{N}]/gu, '' )

// Etsy sends some characters as HTML entities ("I&#39;m")
const decode = text => text.replace( /&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec, hex, name) =>
  dec ? String.fromCodePoint( dec ) : hex ? String.fromCodePoint( parseInt( hex, 16 ) ) : ENTITIES[name] ?? whole )

// For Settings: {configured, connected, shopName, checkedAt, error, waiting}
export async function etsyReviewsState()
{
  const [connection, sync] = await Promise.all( [etsyConnection(), ChannelSync.findByPk( CHANNEL )] )

  return {...connection, checkedAt: sync?.checkedAt?.toISOString() ?? null, error: sync?.error ?? null, waiting: sync?.missing ?? []}
}

export async function dismissEtsyReview( transactionId )
{
  await sequelize.transaction( async transaction => {
    const sync = await ChannelSync.findByPk( CHANNEL, {transaction, lock: transaction.LOCK.UPDATE} )

    await sync?.update( {missing: (sync.missing ?? []).filter( r => r.transactionId !== transactionId )}, {transaction} )
  } )
}
