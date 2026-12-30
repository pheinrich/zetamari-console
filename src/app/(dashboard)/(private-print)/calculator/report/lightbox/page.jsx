import { readContours } from '@/db/actions/contour'
import { readSettings } from '@/db/actions/settings'

import LightboxReport from './LightboxReport'

// Printable report for the whole lightbox, reached from its "Print Report"
// button. Its pieces come from the browser tab's own copy, as in the
// working panel's report (page.jsx one level up).
export default async function CalculatorLightboxReportPage()
{
  const [contours, settings] = await Promise.all( [readContours(), readSettings()] )

  return <LightboxReport contours={contours} initialSettings={settings} />
}
