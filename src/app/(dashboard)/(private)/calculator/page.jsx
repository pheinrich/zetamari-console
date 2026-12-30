import { readContours } from '@/db/actions/contour'
import { readProposalEntries } from '@/db/actions/proposal'
import { readProducts, readWoodenBaseProducts } from '@/db/actions/product'
import { readShapeTypes } from '@/db/actions/shapeType'
import { readSettings, readCostFactors } from '@/db/actions/settings'

import MirrorCalculator from './MirrorCalculator'

// Entry points: /calculator (whatever this browser tab last had, or a blank
// working panel), ?productId=N (a product's "Open in Visualizer" button) and
// ?proposal=N (a Proposal's pieces, in the lightbox, to save back to it).
// What's in the working panel and lightbox is never in the URL - see
// MirrorCalculator.
// None of these tie the working panel to a product in an ongoing way -
// the Visualizer is exploratory local state; "Copy From..." (in the
// working panel's header) only ever copies a product's values in once,
// and the only persistence action is the Pricing tab's "Create New
// Product..." button (see StatsSummary.jsx/CreateNewProductDialog.jsx,
// which replaced the old ⋮ menu's "Save New Wooden Base.../Save New
// Mirror Glass..." items), which forks the current shape/dimensions -
// plus a Bill of Materials line for each Pricing-tab Material row
// currently checked "Include" - into a brand new, hidden draft Product.
//
// substrateProducts already carries every wooden base product's full
// WoodenBaseInfo (dimensions + outside/inside/rabbet contours), so no
// separate per-product fetch is needed here.
// (Kept the `substrateProducts`/`substrateInfo` naming through the
// calculator subsystem below - it's this feature's own working-geometry
// vocabulary, not a direct reference to the renamed Product.type/model -
// see the 20260723000000-rename-product-types.js migration.)
//
// `products` is the full catalog (every type) - CreateNewProductDialog's
// per-category Bill of Materials pickers filter it client-side, same as
// BomEditor.jsx's own material picker already does on the product edit
// page.
export default async function CalculatorPage( {searchParams} )
{
  const params = await searchParams

  // settings/costFactors feed the new configurationCost.js pipeline (see
  // StatsSummary.jsx) - the same Settings/CostFactor data the real
  // product-costing system reads, fetched once here (server-side, like
  // everything else on this page) rather than per-render in the client
  // component below.
  const [contours, substrateProducts, products, shapeTypes, settings, costFactors, proposal] = await Promise.all([
    readContours(),
    readWoodenBaseProducts(),
    readProducts(),
    readShapeTypes(),
    readSettings(),
    readCostFactors(),
    /^\d+$/.test( params?.proposal ?? '' ) ? readProposalEntries( params.proposal ) : null,
  ])

  const product = proposal ? null : substrateProducts.find( p => p.id === Number( params?.productId ) ) ?? null

  return (

    // Keyed so that opening something else starts it afresh. MirrorCalculator
    // changes the URL itself without this page rendering again.
    <MirrorCalculator
      key={proposal ? `proposal-${proposal.id}` : product ? `product-${product.id}` : 'tab'}
      proposal={proposal}
      resume={'1' === params?.resume}
      product={product}
      contours={contours}
      substrateProducts={substrateProducts}
      products={products}
      shapeTypes={shapeTypes}
      shopSettings={settings}
      costFactors={costFactors}
    />
  )
}
