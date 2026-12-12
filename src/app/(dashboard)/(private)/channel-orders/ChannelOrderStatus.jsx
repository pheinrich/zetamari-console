'use client'

import { StatusChip, StatusIcon, StatusLabel } from '@/components/StatusMarks'

import { ORDER_STATUS_COLORS, ORDER_STATUS_ICONS, ORDER_STATUS_LABELS } from './channelOrderFormat'

const marks = status => ({label: status, icon: ORDER_STATUS_ICONS[status], color: ORDER_STATUS_COLORS[status]})

// A Channel Order's status, each shown as components/StatusMarks.jsx does

// In a table, or beside its order number: its icon, named in a tooltip
export function ChannelOrderStatusIcon( {status, size} )
{
  return <StatusIcon {...marks( status )} size={size} />
}

// In a picker: its icon, then its name, capitalized
export function ChannelOrderStatusLabel( {status} )
{
  return <StatusLabel {...marks( status )} label={ORDER_STATUS_LABELS[status]} />
}

// On its page: a chip
export default function ChannelOrderStatusChip( {status, size} )
{
  return <StatusChip {...marks( status )} size={size} />
}
