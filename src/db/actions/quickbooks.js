'use server'

import { unauthorized } from 'next/navigation'

import sequelize from '@/db/sequelize'
import { auth } from '@/lib/auth'
import { QBO_DOC_TYPES, qboConnection, qboQuery, qboRead, qboSave } from '@/libs/quickbooks'

// The QuickBooks test page: list, read, create and update QBO sales
// receipts and invoices (libs/quickbooks.js does the talking). Documents
// travel to the browser in a simplified shape - see toDoc() - and come
// back the same way; only item lines are editable, and any other lines a
// document has (discounts, for example) are kept as QBO has them.

const LIST_LIMIT = 200

async function requireSession()
{
  const session = await auth()

  if( !session )
    unauthorized()

  await sequelize.sync()
}

function checkType( type )
{
  if( !QBO_DOC_TYPES.includes( type ) )
    throw new Error( `Unknown QuickBooks document type: ${type}` )
}

function checkDate( date )
{
  if( date && !/^\d{4}-\d{2}-\d{2}$/.test( date ) )
    throw new Error( `Not a date: ${date}` )
}

export async function readQboConnection()
{
  await requireSession()

  return qboConnection()
}

// The most recent (up to LIST_LIMIT) documents of one type dated from..to.
export async function listQboDocs( type, {from, to} = {} )
{
  await requireSession()
  checkType( type )
  checkDate( from )
  checkDate( to )

  const where = [from && `TxnDate >= '${from}'`, to && `TxnDate <= '${to}'`].filter( Boolean )
  const query = `SELECT * FROM ${type}${where.length ? ` WHERE ${where.join( ' AND ' )}` : ''} ORDERBY TxnDate DESC MAXRESULTS ${LIST_LIMIT}`
  const docs = await qboQuery( type, query )

  return {docs: docs.map( d => toDoc( type, d ) ), limited: docs.length >= LIST_LIMIT}
}

export async function readQboDoc( type, id )
{
  await requireSession()
  checkType( type )

  return toDoc( type, await qboRead( type, id ) )
}

// Active customers and sellable items, for the editor's pickers.
export async function readQboLookups()
{
  await requireSession()

  const [customers, items] = await Promise.all( [
    qboQuery( 'Customer', 'SELECT * FROM Customer WHERE Active = true MAXRESULTS 1000' ),
    qboQuery( 'Item', 'SELECT * FROM Item WHERE Active = true MAXRESULTS 1000' ),
  ] )

  return {
    customers: customers.map( c => ({id: c.Id, name: c.DisplayName}) ).sort( byName ),
    items: items
      .filter( i => ['Service', 'Inventory', 'NonInventory'].includes( i.Type ) )
      .map( i => ({id: i.Id, name: i.FullyQualifiedName ?? i.Name, unitPrice: i.UnitPrice ?? null, description: i.Description ?? ''}) )
      .sort( byName ),
  }
}

// Creates the document when it has no id, otherwise updates it. Returns
// the document as QBO saved it.
export async function saveQboDoc( type, doc )
{
  await requireSession()
  checkType( type )
  checkDate( doc.txnDate )
  checkDate( doc.dueDate )

  if( type === 'Invoice' && !doc.customerId )
    throw new Error( 'An invoice needs a customer' )

  const itemLines = (doc.lines ?? []).filter( l => l.itemId ).map( l => {
    const qty = Number( l.qty ) || 0
    const unitPrice = Number( l.unitPrice ) || 0

    return {
      DetailType: 'SalesItemLineDetail',
      Amount: Math.round( qty * unitPrice * 100 ) / 100,
      Description: l.description || undefined,
      SalesItemLineDetail: {ItemRef: {value: l.itemId}, Qty: qty, UnitPrice: unitPrice},
    }
  } )

  if( !itemLines.length )
    throw new Error( 'Add at least one line with an item' )

  let otherLines = []

  if( doc.id )
  {
    const current = await qboRead( type, doc.id )

    if( current.SyncToken !== doc.syncToken )
      throw new Error( 'This document changed in QuickBooks since it was loaded - reload it and try again' )

    otherLines = (current.Line ?? []).filter( l => !['SalesItemLineDetail', 'SubTotalLineDetail'].includes( l.DetailType ) )
  }

  const data = {
    ...(doc.id ? {Id: doc.id, SyncToken: doc.syncToken, sparse: true} : {}),
    TxnDate: doc.txnDate || undefined,
    DocNumber: doc.docNumber || undefined,
    CustomerRef: doc.customerId ? {value: doc.customerId} : undefined,
    PrivateNote: doc.memo ?? undefined,
    Line: [...itemLines, ...otherLines],
    ...(type === 'Invoice' && doc.dueDate ? {DueDate: doc.dueDate} : {}),
  }

  return toDoc( type, await qboSave( type, data ) )
}

function toDoc( type, d )
{
  return {
    type,
    id: d.Id,
    syncToken: d.SyncToken,
    docNumber: d.DocNumber ?? '',
    txnDate: d.TxnDate ?? '',
    dueDate: d.DueDate ?? '',
    customerId: d.CustomerRef?.value ?? '',
    customerName: d.CustomerRef?.name ?? '',
    memo: d.PrivateNote ?? '',
    total: d.TotalAmt ?? 0,
    balance: d.Balance ?? null,
    lines: (d.Line ?? [])
      .filter( l => l.DetailType === 'SalesItemLineDetail' )
      .map( l => ({
        itemId: l.SalesItemLineDetail?.ItemRef?.value ?? '',
        itemName: l.SalesItemLineDetail?.ItemRef?.name ?? '',
        description: l.Description ?? '',
        qty: l.SalesItemLineDetail?.Qty ?? 1,
        unitPrice: l.SalesItemLineDetail?.UnitPrice ?? l.Amount ?? 0,
        amount: l.Amount ?? 0,
      }) ),
    otherLines: (d.Line ?? [])
      .filter( l => !['SalesItemLineDetail', 'SubTotalLineDetail'].includes( l.DetailType ) )
      .map( l => ({kind: l.DetailType.replace( /LineDetail$/, '' ), description: l.Description ?? '', amount: l.Amount ?? 0}) ),
  }
}

function byName( a, b )
{
  return a.name.localeCompare( b.name )
}
