import { readContours } from '@/db/actions/contour'
import { readSettings } from '@/db/actions/settings'

import WorkingPanelReport from './WorkingPanelReport'

// Printable report for the Visualizer's working panel, reached from its
// "Print Report" menu item. What was on it comes from the browser tab's own
// copy (visualizer.js), which this page, opened in a frame there, shares.
export default async function CalculatorReportPage()
{
  const [contours, settings] = await Promise.all( [readContours(), readSettings()] )

  return <WorkingPanelReport contours={contours} initialSettings={settings} />
}
