import { addDays, format, isValid, parseISO } from 'date-fns'

// An occurrence (BasicEvent) as its editors show it: a date, a title and
// start/end times on that date - 'YYYY-MM-DD' and 'HH:mm' strings, read
// and written in the browser's time zone - rather than the two stored
// datetimes.

// A stored occurrence -> {date, title, startTime, endTime, endDays}.
// `endDays` is how many days after its date it ends - 0 for nearly
// every one, but older all-day entries (and multi-day shows) span
// midnight, and keep doing so when edited.
export function splitOccurrence( {title, startDatetime, endDatetime} )
{
  const start = new Date( startDatetime )
  const end = new Date( endDatetime )
  const date = format( start, 'yyyy-MM-dd' )

  return {
    title: title ?? '',
    date,
    startTime: format( start, 'HH:mm' ),
    endTime: format( end, 'HH:mm' ),
    endDays: Math.round( (parseISO( format( end, 'yyyy-MM-dd' ) ) - parseISO( date )) / 86400000 ),
  }
}

// 'YYYY-MM-DD' + 'HH:mm' -> a Date (local time), or null
export function combine( date, time )
{
  if( !date || !time )
    return null

  const value = parseISO( `${date}T${time}` )

  return isValid( value ) ? value : null
}

// -> {startDatetime, endDatetime} for a complete draft, or {error}
export function toDatetimes( {title, date, startTime, endTime, endDays = 0} )
{
  if( !title?.trim() )
    return {error: 'Each occurrence needs a title'}

  const startDatetime = combine( date, startTime )
  const endDatetime = combine( date && endDays ? format( addDays( parseISO( date ), endDays ), 'yyyy-MM-dd' ) : date, endTime )

  if( !startDatetime || !endDatetime )
    return {error: 'Each occurrence needs a date, a start time and an end time'}

  if( endDatetime < startDatetime )
    return {error: `"${title.trim()}" ends before it starts`}

  return {startDatetime, endDatetime}
}

export const isBlankDraft = d => !d.title?.trim() && !d.date && !d.startTime && !d.endTime

// The start date a class SKU carries: "CSMirror-20270227" -> '2027-02-27',
// or '' when it has none (or not a real date)
export function skuStartDate( sku )
{
  const m = sku?.trim().match( /-(\d{4})(\d{2})(\d{2})$/ )

  if( !m )
    return ''

  const date = `${m[1]}-${m[2]}-${m[3]}`

  return isValid( parseISO( date ) ) && format( parseISO( date ), 'yyyy-MM-dd' ) === date ? date : ''
}

// The usual class schedules: one occurrence per consecutive day.
export const CLASS_TEMPLATES = [
  {
    label: 'Default 2-day',
    days: [
      {title: 'Design/Assemble', startTime: '09:30', endTime: '16:30'},
      {title: 'Grout', startTime: '09:30', endTime: '12:30'},
    ],
  },
  {
    label: 'Default 3-day',
    days: [
      {title: 'Design/Assemble', startTime: '09:30', endTime: '16:30'},
      {title: 'Assemble', startTime: '09:30', endTime: '16:30'},
      {title: 'Grout', startTime: '09:30', endTime: '12:30'},
    ],
  },
]

// A template's occurrences, starting on `startDate` ('YYYY-MM-DD')
export function templateOccurrences( template, startDate )
{
  const first = parseISO( startDate )

  return template.days.map( (day, i) => ({...day, date: format( addDays( first, i ), 'yyyy-MM-dd' )}) )
}

// The month view's class bars: a Live Class's occurrences on consecutive
// days (each starting and ending on the same day) join into one run,
// cut into pieces at week boundaries - `firstDay` is the calendar's
// first day of the week, 0 = Sunday - as a month grid draws a multi-day
// entry one week row at a time. -> {pieces, rest}: each piece is
// {liveClass, first (is it the run's first piece), occurrences}; `rest`
// is every occurrence not in a run of two or more days.
export function classRuns( basicEvents, firstDay = 0 )
{
  const runs = []
  const rest = []
  const byClass = new Map()

  for( const e of basicEvents )
  {
    const {date, endDays} = splitOccurrence( e )

    if( !e.LiveClass || endDays )
    {
      rest.push( e )
      continue
    }

    if( !byClass.has( e.LiveClass.id ) )
      byClass.set( e.LiveClass.id, [] )

    byClass.get( e.LiveClass.id ).push( {e, date} )
  }

  for( const items of byClass.values() )
  {
    items.sort( (a, b) => new Date( a.e.startDatetime ) - new Date( b.e.startDatetime ) )

    let run = []

    for( const item of items )
    {
      const prev = run[run.length - 1]

      if( prev && format( addDays( parseISO( prev.date ), 1 ), 'yyyy-MM-dd' ) !== item.date )
      {
        runs.push( run )
        run = []
      }

      run.push( item )
    }

    runs.push( run )
  }

  const pieces = []

  for( const run of runs )
  {
    if( run.length < 2 )
    {
      rest.push( ...run.map( item => item.e ) )
      continue
    }

    let piece = null

    run.forEach( (item, i) => {
      if( !piece || parseISO( item.date ).getDay() === firstDay )
      {
        piece = {liveClass: run[0].e.LiveClass, first: 0 === i, occurrences: []}
        pieces.push( piece )
      }

      piece.occurrences.push( item.e )
    } )
  }

  return {pieces, rest}
}
