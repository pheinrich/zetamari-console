'use client'

import { StatusChip, StatusIcon, StatusLabel } from '@/components/StatusMarks'

import { EMAIL_STATUS_COLORS, EMAIL_STATUS_ICONS } from '../channel-orders/channelOrderFormat'

const marks = status => ({label: status, icon: EMAIL_STATUS_ICONS[status], color: EMAIL_STATUS_COLORS[status]})

// An inbound email's status, each shown as components/StatusMarks.jsx does

// In a table: its icon, named in a tooltip with `detail` (e.g. why it failed)
export function EmailStatusIcon( {status, detail} )
{
  return <StatusIcon {...marks( status )} detail={detail} />
}

// In a picker: its icon, then its name
export function EmailStatusLabel( {status} )
{
  return <StatusLabel {...marks( status )} />
}

// On its page: a chip
export default function EmailStatusChip( {status, size} )
{
  return <StatusChip {...marks( status )} size={size} />
}
