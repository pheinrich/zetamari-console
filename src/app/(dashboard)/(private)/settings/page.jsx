import Grid from '@mui/material/Grid2'

import { readSettings, readCostFactors } from '@/db/actions/settings'
import { readArtfulHomeSync } from '@/db/actions/artfulHome'
import { readQboConnection } from '@/db/actions/quickbooks'
import ArtfulHomeSync from './ArtfulHomeSync'
import QuickBooksConnection from './QuickBooksConnection'
import SettingsForm from './SettingsForm'

// "Check now" on Artful Home runs here, and paces its requests
export const maxDuration = 120

export default async function SettingsPage( {searchParams} )
{
  const [settings, costFactors, qbo, artfulHome, params] = await Promise.all([readSettings(), readCostFactors(), readQboConnection(), readArtfulHomeSync(), searchParams])

  return (
    <>
      <Grid container spacing={6}>
        <Grid size={{ xs: 12 }}>
          <SettingsForm initialData={settings} costFactors={costFactors} />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <QuickBooksConnection connection={qbo} outcome={params?.qbo ?? null} />
        </Grid>
        <Grid size={{ xs: 12 }}>
          <ArtfulHomeSync sync={artfulHome} />
        </Grid>
      </Grid>
    </>
  )
}
