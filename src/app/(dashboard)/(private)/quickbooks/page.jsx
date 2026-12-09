import { readQboConnection } from '@/db/actions/quickbooks'
import QuickBooksTest from './QuickBooksTest'

// A test page for the QuickBooks Online connection: load, edit and create
// sales receipts and invoices. `?qbo=` is set by /api/qbo/callback after
// connecting: "connected", or what went wrong.
export default async function QuickBooksPage( {searchParams} )
{
  const [connection, {qbo: outcome}] = await Promise.all( [readQboConnection(), searchParams] )

  return <QuickBooksTest connection={connection} outcome={outcome ?? null} />
}
