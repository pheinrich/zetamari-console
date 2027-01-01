import Grid from '@mui/material/Grid2'

import { readSettings, readCostFactors } from '@/db/actions/settings'
import { readArtfulHomeSync } from '@/db/actions/artfulHome'
import { readEtsyReviews } from '@/db/actions/etsyReviews'
import { readQboConnection } from '@/db/actions/quickbooks'
import ArtfulHomeSync from './ArtfulHomeSync'
import EtsyReviews from './EtsyReviews'
import QuickBooksConnection from './QuickBooksConnection'
import SettingsForm from './SettingsForm'

// "Check now" on Artful Home and Etsy runs here, and paces its requests
export const maxDuration = 60

export default async function SettingsPage( {searchParams} )
{
  const [settings, costFactors, qbo, artfulHome, etsyReviews, params] = await Promise.all([readSettings(), readCostFactors(), readQboConnection(), readArtfulHomeSync(), readEtsyReviews(), searchParams])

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
        <Grid size={{ xs: 12 }}>
          <EtsyReviews reviews={etsyReviews} />
        </Grid>
      </Grid>
    </>
  )
}
