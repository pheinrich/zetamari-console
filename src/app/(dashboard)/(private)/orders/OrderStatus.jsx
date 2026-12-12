'use client'

import { StatusIcon, StatusLabel } from '@/components/StatusMarks'

// An Order's status is its fulfillment (utils/shipments.js's
// orderFulfillment()), least to most along - 'open' is none yet
export const STATUS_ORDER = ['open', 'in fulfillment', 'partly shipped', 'shipped']
export const STATUS_LABELS = {open: 'Open', 'in fulfillment': 'In fulfillment', 'partly shipped': 'Partly shipped', shipped: 'Shipped'}
const STATUS_COLORS = {open: 'secondary', 'in fulfillment': 'info', 'partly shipped': 'warning', shipped: 'success'}

const STATUS_ICONS = {
  open: 'ri-inbox-line',
  'in fulfillment': 'ri-box-3-line',
  'partly shipped': 'ri-truck-line',
  shipped: 'ri-checkbox-circle-line',
}

export const orderStatus = fulfillmentStatus => fulfillmentStatus ?? 'open'

const marks = status => ({label: STATUS_LABELS[status], icon: STATUS_ICONS[status], color: STATUS_COLORS[status]})

// Each shown as components/StatusMarks.jsx does

// In a table: its icon, named in a tooltip - with the day it shipped,
// once it has
export function OrderStatusIcon( {status, completedOn, size} )
{
  const m = marks( status )

  return <StatusIcon {...m} label={completedOn ? `${m.label} ${completedOn}` : m.label} size={size} />
}

// In a picker or a heading: its icon, then its name
export function OrderStatusLabel( {status} )
{
  return <StatusLabel {...marks( status )} />
}
