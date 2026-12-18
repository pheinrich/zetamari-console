// Display helpers shared by the Channel Order and Inbound Email pages.

const CHANNEL_LABELS = {
  artfulhome: 'Artful Home',
  direct: 'Direct',
  etsy: 'Etsy',
  faire: 'Faire',
  givingtree: 'Giving Tree Gallery',
  houzz: 'Houzz',
  indieme: 'IndieMe',
  plumbottom: 'Plum Bottom Gallery',
  quickbooks: 'QuickBooks',
  squarespace: 'Squarespace',
}

export function channelLabel( channel )
{
  return CHANNEL_LABELS[channel] ?? channel ?? '—'
}

// DECIMAL columns arrive as strings ("4315.00"); null stays a dash.
export function money( value )
{
  if( value === null || value === undefined || value === '' )
    return '—'

  return Number( value ).toLocaleString( 'en-US', {style: 'currency', currency: 'USD'} )
}

// "Faire #NMZZCY8JX2" - what ChannelOrderRef shows, for sorting and search
export function channelOrderText( order )
{
  return `${channelLabel( order.channel )} #${order.externalOrderId}`
}

// A buyer as NameLines (components/CustomerName.jsx) shows a customer:
// {name, contact} - their company with their name beneath, else their name
export function buyerNames( order )
{
  const company = order.buyerCompany?.trim(), person = order.buyerName?.trim()

  return {name: company || person || '—', contact: (company && person) || null}
}

// 'YYYY-MM-DD' -> "Wed, Nov 26, 2026"
export function shipDateText( date )
{
  return date ? new Date( `${date}T00:00:00` ).toLocaleDateString( 'en-US', {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'} ) : '—'
}

export function dateTime( value )
{
  return value ? new Date( value ).toLocaleString( 'en-US', {dateStyle: 'medium', timeStyle: 'short'} ) : '—'
}

// What a Channel Order is worth to show in a list: the channel's total
// (for Faire, the payout after commission), else the item subtotal,
// else - for channels that report neither, like Artful Home - the sum
// of its lines when every line is priced (readChannelOrders()' lineTotal).
export function orderAmount( order )
{
  return order.total ?? order.subtotal ?? order.lineTotal ?? null
}

export const ORDER_STATUS_COLORS = {new: 'info', accepted: 'success', dismissed: 'secondary'}

// Each status's Remix icon, and its name in a picker - see ChannelOrderStatus.jsx
export const ORDER_STATUS_ICONS = {new: 'ri-inbox-line', accepted: 'ri-shopping-bag-3-line', dismissed: 'ri-eye-off-line'}
export const ORDER_STATUS_LABELS = {new: 'New', accepted: 'Accepted', dismissed: 'Dismissed'}

export const EMAIL_STATUS_COLORS = {received: 'info', parsed: 'success', ignored: 'secondary', failed: 'error'}

// Each status's Remix icon, shown with it - see channel-emails/EmailStatus.jsx
export const EMAIL_STATUS_ICONS = {received: 'ri-mail-unread-line', parsed: 'ri-mail-check-line', ignored: 'ri-eye-off-line', failed: 'ri-close-circle-line'}

export const EMAIL_KIND_LABELS = {'new-order': 'New order', other: 'Other notice', unrecognized: 'Unrecognized', forward: 'Forward'}
