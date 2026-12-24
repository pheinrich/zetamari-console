'use server'

import { unauthorized } from 'next/navigation'

import { QueryTypes } from 'sequelize'

import sequelize from '@/db/sequelize'
import { auth } from '@/libs/auth'

// Figures for the home dashboard. Sales come from accepted Channel Orders:
// the QuickBooks history import (import-qbo-history.mjs) plus orders
// accepted from channel emails since - a QuickBooks sale hand-copied from
// one of those is left dismissed (see the qbo-dedupe merge), so nothing
// is counted twice. They're a readout for spotting trends, not the books:
// QuickBooks stays the system of record (docs/adr/0001).

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
}

// What a Channel Order is worth, as channelOrderFormat's orderAmount()
// reckons it: the channel's total, else its subtotal, else the sum of its
// lines when every line is priced (Artful Home reports only line prices).
const AMOUNT = `COALESCE( co.total, co.subtotal, (
  SELECT CASE WHEN COUNT(*) > 0 AND COUNT( l.unitPrice * l.quantity ) = COUNT(*) THEN SUM( l.unitPrice * l.quantity ) END
  FROM ChannelOrderLines l WHERE l.channelOrderId = co.id ) )`

const isoDate = date => date.toISOString().slice( 0, 10 )

// The same day `years` from `iso` (a YYYY-MM-DD date); Feb 29 becomes
// Feb 28 in a year without one.
function shiftYears( iso, years )
{
  const date = new Date( Date.UTC( Number( iso.slice( 0, 4 ) ) + years, Number( iso.slice( 5, 7 ) ) - 1, Number( iso.slice( 8, 10 ) ) ) )

  return date.getUTCDate() === Number( iso.slice( 8, 10 ) ) ? isoDate( date ) : isoDate( new Date( date.getTime() - 864e5 * date.getUTCDate() ) )
}

// What's waiting on someone, besides orders past their ship-by date
// (counted in the browser, with the rest of the pipeline).
export async function readNeedsAttention()
{
  await requireSession()

  const [row] = await sequelize.query( `
    SELECT
      (SELECT COUNT(*) FROM ChannelOrders WHERE status = 'new' AND channel <> 'quickbooks') AS toReview,
      (SELECT COUNT(*) FROM ChannelOrderLines l JOIN ChannelOrders co ON co.id = l.channelOrderId
        WHERE co.status = 'new' AND co.channel <> 'quickbooks' AND l.productId IS NULL AND l.liveClassId IS NULL) AS unmatchedLines,
      (SELECT COUNT(*) FROM InboundEmails WHERE status = 'failed') AS failedEmails`,
  {type: QueryTypes.SELECT} )

  return {
    toReview: Number( row.toReview ),
    unmatchedLines: Number( row.unmatchedLines ),
    failedEmails: Number( row.failedEmails ),
  }
}

// Sales per month of this year and last, and the year to date against the
// same stretch of last year.
export async function readSalesByMonth()
{
  await requireSession()

  const today = isoDate( new Date() )
  const year = Number( today.slice( 0, 4 ) )

  const rows = await sequelize.query( `
    SELECT YEAR( co.orderedOn ) AS year, MONTH( co.orderedOn ) AS month,
      SUM( ${AMOUNT} ) AS amount,
      SUM( CASE WHEN co.orderedOn <= :lastYearToday THEN ${AMOUNT} ELSE 0 END ) AS toDate
    FROM ChannelOrders co
    WHERE co.status = 'accepted' AND co.orderedOn >= :from AND co.orderedOn <= :today
    GROUP BY year, month`,
  {type: QueryTypes.SELECT, replacements: {from: `${year - 1}-01-01`, today, lastYearToday: shiftYears( today, -1 )}} )

  const months = Array.from( {length: 12}, (_, i) => ({month: i + 1, thisYear: 0, lastYear: 0}) )
  let lastYearToDate = 0

  for( const r of rows )
  {
    const amount = Number( r.amount ?? 0 )

    if( Number( r.year ) === year )
      months[r.month - 1].thisYear = amount
    else
    {
      months[r.month - 1].lastYear = amount
      lastYearToDate += Number( r.toDate ?? 0 )
    }
  }

  return {year, months, yearToDate: months.reduce( (sum, m) => sum + m.thisYear, 0 ), lastYearToDate}
}

// The customers who bought most over the last 12 months, each with what
// they bought in the 12 before.
export async function readTopCustomers( limit = 6 )
{
  await requireSession()

  const today = isoDate( new Date() )
  const yearAgo = shiftYears( today, -1 )

  const rows = await sequelize.query( `
    SELECT p.id, p.company, p.firstName, p.lastName, p.email, p.phone,
      SUM( CASE WHEN co.orderedOn > :yearAgo THEN ${AMOUNT} ELSE 0 END ) AS amount,
      SUM( CASE WHEN co.orderedOn > :yearAgo THEN 1 ELSE 0 END ) AS orderCount,
      SUM( CASE WHEN co.orderedOn <= :yearAgo THEN ${AMOUNT} ELSE 0 END ) AS previous
    FROM ChannelOrders co JOIN People p ON p.id = co.customerId
    WHERE co.status = 'accepted' AND co.orderedOn > :twoYearsAgo AND co.orderedOn <= :today
    GROUP BY p.id
    HAVING amount > 0
    ORDER BY amount DESC
    LIMIT :limit`,
  {type: QueryTypes.SELECT, replacements: {today, yearAgo, twoYearsAgo: shiftYears( today, -2 ), limit}} )

  return rows.map( r => ({
    customer: {id: r.id, company: r.company, firstName: r.firstName, lastName: r.lastName, email: r.email, phone: r.phone},
    amount: Number( r.amount ),
    orderCount: Number( r.orderCount ),
    previous: Number( r.previous ?? 0 ),
  }) )
}
