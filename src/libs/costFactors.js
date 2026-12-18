// Computes each CostFactor's default quantity for a product, live from its
// geometry/attributes rather than a cached value - see the
// ProductCostOverride model for why (an override is the only thing
// persisted; the computed default is always freshly derived so it never
// goes stale). Only products with a woodenBaseInfo (the "complex shape"
// mirror case - see WoodenBaseInfo.js) have any geometry to derive area/
// cut-distance from; everything else defaults to 0 and relies entirely on
// overrides.
import { build } from './mirror'
import { woodenBaseRatePerSqIn } from './woodenBaseRates'
import { glassSheetRatePerSqIn } from './glassSheetRates'

// Flat defaults for labor stages that don't correlate with geometry at
// all - design and finishing time are roughly constant regardless of a
// mirror's size, so there's no heuristic to derive them from. In
// minutes, like every other Labor CostFactor (see the
// 20260718000000-labor-quantities-to-minutes.js migration) - these
// quantities are typically well under an hour, so decimal-hour values
// were awkward to read/edit.
const LABOR_DESIGN_MIN = 30
const LABOR_FINISHING_MIN = 5

// Which area-based material CostFactor a BOM component type stands in
// for, once it's actually in the bill of materials - a mirror glass
// component is mirrorGlass, a bead/millefiori/tile component is
// tesserae, a wooden base component is woodenBase. Picture frame/grout/
// birdhouse base/kit/other/assembled (null type) components don't
// correspond to any of the three estimated factors, so they don't
// supersede anything.
const TYPE_TO_FACTOR = {
  'mirror glass': 'mirrorGlass',
  bead: 'tesserae',
  millefiori: 'tesserae',
  tile: 'tesserae',
  'wooden base': 'woodenBase',
}

// Which Settings weight-per-sqin constant a Material CostFactor's
// computed area converts to weight with - see the
// 20260723030000-settings-weight-per-sqin.js migration. Only the four
// area-based Material factors have a physical weight to speak of; 'bom'
// is a $ pass-through (its BOM lines' own weight is summed separately),
// and Machine/Labor factors aren't materials at all. Shared between
// db/actions/productCost.js's sumEffectiveWeight() (real, DB-backed
// products) and the Visualizer's synthetic-product cost module (no DB
// product at all) - both need the same mapping, so it lives here rather
// than being duplicated.
export const MATERIAL_WEIGHT_FIELD = {
  tesserae: 'tesseraeWeightPerSqIn',
  mirrorGlass: 'mirrorGlassWeightPerSqIn',
  grout: 'groutWeightPerSqIn',
  woodenBase: 'woodenBaseWeightPerSqIn',
}

// Rebuilds the same JSTS geometry the calculator itself uses (see
// libs/mirror.js's build(), also called from WoodenBaseInfoView.jsx on
// the product detail page) - null if this product has no woodenBaseInfo
// (not a mirror/complex-shape product) to build from, or if build()
// can't actually construct geometry for this woodenBaseInfo (e.g. its
// outside Contour is a custom shape family that's missing svgData - see
// build()'s own error message). Falling back to null rather than letting
// that propagate keeps this one product's incomplete shape data from
// taking down every quantity below (mosaic area, cut distance, etc. all
// just default to 0, same as a product with no woodenBaseInfo at all) -
// only the geometry-derived numbers are affected, not e.g. its BOM-based
// costs, which don't need a mirror at all.
function buildGeometry( product )
{
  const si = product?.woodenBaseInfo

  if( !si )
    return null

  try
  {
    return build(
      si.width,
      si.height,
      si.border,
      si.outside?.shape?.key,
      si.outside?.svgData,
      si.inside?.svgData,
      si.rabbet?.svgData,
    )
  }
  catch( err )
  {
    console.error( `buildGeometry: product ${product?.id} (woodenBaseInfo ${si.id}) - ${err.message}` )

    return null
  }
}

// The only unit pairs a quantity ever needs converting between when its
// rate is quoted differently than its quantity is tracked (see
// CostFactor.rateUnit) - just the two time units so far.
const MINUTES_PER_UNIT = {min: 1, hr: 60}

// Converts a factor's quantity (tracked in CostFactor.unit) into
// whatever unit its CostFactor.rate is quoted in (CostFactor.rateUnit,
// falling back to unit itself when null - the common case), so
// `quantity * rate` always multiplies like units. Only Labor factors
// currently have a rateUnit that differs from their unit (minutes
// tracked, but priced per hour - see the
// 20260719000000-labor-rate-unit-hours.js migration); anything else is
// a no-op.
export function convertToRateUnit( quantity, factor )
{
  const rateUnit = factor.rateUnit || factor.unit

  if( rateUnit === factor.unit )
    return quantity

  const fromMinutes = MINUTES_PER_UNIT[factor.unit]
  const toMinutes = MINUTES_PER_UNIT[rateUnit]

  if( !fromMinutes || !toMinutes )
    return quantity

  return quantity * (fromMinutes / toMinutes)
}

// A BOM line's per-unit cost: whichever supplier it explicitly names
// (`line.supplierId`); failing that, the material's preferred supplier
// (SupplierProduct.preferred) if it has a price; failing that, the
// cheapest available SupplierProduct.cost. `material.suppliers` is
// expected to be eager-loaded with the join's `cost` and `preferred`
// attributes (see
// productCost.js's loadProductForCosting) - each entry is a Supplier row
// with its SupplierProduct join data nested under `.SupplierProduct`,
// matching the same shape already used on the product detail page's
// SupplierProductView.jsx.
export function resolveSupplierCost( material, supplierId )
{
  const priced = (material?.suppliers ?? [])
    .map( s => ({id: s.id, cost: s.SupplierProduct?.cost, preferred: Boolean( s.SupplierProduct?.preferred )}) )
    .filter( s => null != s.cost )

  if( supplierId )
    return priced.find( s => s.id === supplierId )?.cost ?? 0

  const preferred = priced.find( s => s.preferred )

  if( preferred )
    return preferred.cost

  return priced.length ? Math.min( ...priced.map( s => s.cost ) ) : 0
}

// Which area-based CostFactors are superseded by a real BOM line, and so
// should default to excluded from this product's cost (still
// overridable - see ProductCostOverride.enabledOverride). A factor is
// superseded as soon as any BOM line's material has a type that maps to
// it, regardless of how many such lines there are.
export function computeSupersededFactors( product )
{
  const superseded = new Set()

  for( const line of product?.bomLines ?? [] )
  {
    const factorKey = TYPE_TO_FACTOR[line.material?.type]

    if( factorKey )
      superseded.add( factorKey )
  }

  return superseded
}

// How many copies of a kerf-padded rectangular piece fit on one sheet of
// plywood - a simple grid-packing estimate (no rotation/mixed-shape
// nesting), tried both ways round (piece as-is, and piece rotated 90°)
// since an oblong piece can pack differently depending on which
// dimension runs along the sheet's length; whichever orientation fits
// more wins, same as a real cutter would pick. Reproduces the worked
// example from the 20260731000000-sheet-breakage-cost-factor.js
// migration: a 30" circle blank, kerf-padded to 30.5"x30.5", against a
// 48.5"x96.5" sheet - floor(48.5/30.5) x floor(96.5/30.5) = 1 x 3 = 3
// either way (a square piece packs the same both ways round). Zero if
// any input is missing/non-positive (no sheet configured, or a piece
// that doesn't fit at all) rather than Infinity/NaN.
function computeGridPiecesPerSheet( pieceWidth, pieceHeight, sheetWidth, sheetHeight )
{
  if( !(pieceWidth > 0) || !(pieceHeight > 0) || !(sheetWidth > 0) || !(sheetHeight > 0) )
    return 0

  const straight = Math.floor( sheetWidth / pieceWidth ) * Math.floor( sheetHeight / pieceHeight )
  const rotated = Math.floor( sheetWidth / pieceHeight ) * Math.floor( sheetHeight / pieceWidth )

  return Math.max( straight, rotated )
}

// `settings` is the Settings row (see db/models/Settings.js) holding the
// shop's process constants - feed rate/power draw convert cut distance
// into machine run-time, and the sq-in/hr throughput constants seed the
// sanding/gluing/grouting heuristics. Any of these can be null/unset
// (not yet configured), in which case the dependent quantities default
// to 0 rather than a misleading guess. Machine-category CostFactors
// (machineWear, utilities) are both tracked in minutes now, same as
// Labor's laborCnc - all three are just "how long was the machine
// cutting" (see the 20260728000000-bit-wear-cost-factor.js migration,
// which moved Machine Wear off cut-distance-in-inches and Utilities off
// hours, onto this shared runTimeMin) - converted to whatever each
// factor's rate is actually quoted in (CostFactor.rateUnit) by
// convertToRateUnit() below, not here. The *RateSqInPerHr constants are a
// throughput (sq-in of coverage per hour, bigger = faster), so hours is
// area/rate, and the labor quantities multiply that back out to minutes.
export function computeDefaultQuantities( product, settings )
{
  const mirror = buildGeometry( product )

  // Mosaic surface (outside minus inside), matching calculatorStats.js's
  // computeAreaStats() totalArea - the same "how much tesserae/mirror
  // glass actually covers this piece" figure already shown on the
  // calculator's Pricing tab. Grout's default quantity rides along on
  // the same figure - grout fills the joints across that same mosaic
  // surface, and (like tesserae/gluing/grouting-labor before it) this
  // is an area-based estimate, not a precise joint-area calculation.
  const mosaicArea = mirror ? (mirror.outside.dims.area - (mirror.inside?.dims?.area ?? 0)) : 0
  const mirrorGlassArea = mirror?.glass?.obb?.area ?? 0

  // The wood OBB grown by twice the profiling bit's width in each
  // direction (see Settings.profilingKerfIn) - two adjacent pieces on the
  // same sheet of plywood can't share a single cut line, so a piece's
  // true footprint (for costing how many fit on a sheet, not for the
  // simple per-sq-in estimate this used to be the only input to) needs a
  // full bit-width of clearance on every side. getMinBoundRect()
  // (libs/mirror.js) exposes the OBB's raw, unpadded width/height for
  // exactly this - build() itself has no Settings to read, and also runs
  // client-side in the calculator for live interactivity, so the padding
  // has to happen here instead. Guarded on `mirror` explicitly (like
  // cutDistance below) since `undefined + 2*kerf` would otherwise be a
  // non-zero number instead of the 0 a product with no geometry should
  // get.
  const kerf = settings?.profilingKerfIn || 0
  const woodenBaseWidth = mirror ? (mirror.outside.obb.width + 2*kerf) : 0
  const woodenBaseHeight = mirror ? (mirror.outside.obb.height + 2*kerf) : 0
  const woodenBaseArea = woodenBaseWidth * woodenBaseHeight

  // Parenthesized so each `?? 0` fallback applies before the
  // multiplication, not after - `2 * mirror?.outside?.dims?.perimeter ?? 0`
  // (no parens) parses as `(2 * mirror?.outside?.dims?.perimeter) ?? 0`,
  // and when `mirror` is null (any product without a woodenBaseInfo to
  // build geometry from - i.e. every type except 'wooden base', including
  // 'mirror glass' products), `2 * undefined` is NaN, which
  // `??` does *not* catch (it only replaces null/undefined). That NaN
  // then poisoned machineWear/utilities/laborCnc below for every non-
  // wooden-base product, and broke the Duplicate flow outright since its
  // snapshot submits these as explicit quantityOverride values, which
  // zod's z.coerce.number() rejects for NaN.
  let cutDistance = 2 * (mirror?.outside?.dims?.perimeter ?? 0)

  cutDistance += 2 * (mirror?.inside?.dims?.perimeter ?? 0)
  cutDistance += (mirror?.rabbet?.dims?.perimeter ?? 0)

  // How many of this exact shape actually fit on one sheet - a human's
  // real-world count (WoodenBaseInfo.piecesPerSheet, entered "through
  // experience" when editing the product) always wins over the grid-
  // packing estimate when it's a positive number; computed live
  // otherwise. Feeds Sheet Breakage (Wood) below - see
  // computeGridPiecesPerSheet and the 20260731000000-sheet-breakage-cost-
  // factor.js migration.
  const sheetWidth = settings?.sheetWidthIn || 0
  const sheetHeight = settings?.sheetHeightIn || 0
  const overridePieces = Number( product?.woodenBaseInfo?.piecesPerSheet ) || 0

  const piecesPerSheetWood = mirror
    ? (overridePieces > 0 ? overridePieces : computeGridPiecesPerSheet( woodenBaseWidth, woodenBaseHeight, sheetWidth, sheetHeight ))
    : 0

  // The dollar amount a piece's *effective* per-sheet share costs above
  // the simple per-sq-in estimate (woodenBaseArea x the same derived
  // rate Wooden Base itself now uses - see libs/woodenBaseRates.js) -
  // zero whenever a shape packs efficiently enough that its sq-in share
  // already covers its portion of the sheet, or whenever there isn't
  // enough configured (no sheet cost, or no piece count) to compute a
  // meaningful figure. Already a dollar figure, not a physical quantity -
  // same 'bom' pass-through convention (unit '$', rate 1) as bomCost
  // below.
  const sheetCost = settings?.sheetCostPerSheet || 0

  const sheetBreakageWood = (piecesPerSheetWood > 0 && sheetCost > 0)
    ? Math.max( 0, sheetCost / piecesPerSheetWood - woodenBaseArea * woodenBaseRatePerSqIn( settings ) )
    : 0

  // Mirror glass is cut from sheet stock too - same "only a few copies
  // actually fit on one sheet, so this piece's true share costs more than
  // its simple per-sq-in estimate" penalty as the wood above, just against
  // the shop's mirror glass sheet (Settings.glassSheet*) instead of its
  // plywood sheet. Unlike the wood OBB, this isn't kerf-padded - kerf here
  // specifically means the CNC profiling bit's width (Settings.
  // profilingKerfIn), which doesn't apply to how glass is cut - see the
  // 20260804000000-glass-sheet-breakage.js migration. The manual override
  // (WoodenBaseInfo.glassPiecesPerSheet) lives on the wood shape's own
  // info row, not a separate Mirror Glass product's, since this geometry
  // is that shape's own glass cutout (`mirror.glass`) - see
  // WoodenBaseInfo.js's doc comment.
  const glassWidth = mirror?.glass?.obb?.width ?? 0
  const glassHeight = mirror?.glass?.obb?.height ?? 0
  const glassSheetWidth = settings?.glassSheetWidthIn || 0
  const glassSheetHeight = settings?.glassSheetHeightIn || 0
  const overrideGlassPieces = Number( product?.woodenBaseInfo?.glassPiecesPerSheet ) || 0

  const piecesPerSheetGlass = mirror
    ? (overrideGlassPieces > 0 ? overrideGlassPieces : computeGridPiecesPerSheet( glassWidth, glassHeight, glassSheetWidth, glassSheetHeight ))
    : 0

  const glassSheetCost = settings?.glassSheetCostPerSheet || 0

  const sheetBreakageGlass = (piecesPerSheetGlass > 0 && glassSheetCost > 0)
    ? Math.max( 0, glassSheetCost / piecesPerSheetGlass - mirrorGlassArea * glassSheetRatePerSqIn( settings ) )
    : 0

  const feedRate = settings?.feedRateInPerMin || 0
  const runTimeMin = feedRate > 0 ? cutDistance / feedRate : 0

  const sandingRate = settings?.sandingRateSqInPerHr || 0
  const gluingRate = settings?.gluingRateSqInPerHr || 0
  const groutingRate = settings?.groutingRateSqInPerHr || 0

  // Unlike the three above (nullable, defaulting to 0 minutes until a
  // shop configures them), assemblyRateSqInPerHr is `allowNull: false`
  // with a real default (300 - see db/models/Settings.js), so a shop that
  // never touches Settings still gets a non-zero Assembly estimate here.
  const assemblyRate = settings?.assemblyRateSqInPerHr || 0

  // Already a dollar figure, not a physical quantity - see the "bom"
  // CostFactor's unit ('$') and its rate profiles (seeded at 1, a
  // pass-through) in the 20260717000000-add-bom-cost-factor.js migration.
  const bomCost = (product?.bomLines ?? []).reduce(
    (sum, line) => sum + (line.quantity || 0) * resolveSupplierCost( line.material, line.supplierId ),
    0
  )

  return {
    // Raw geometry/production figures alongside the per-CostFactor-key
    // quantities below - not CostFactor keys themselves (no collision with
    // any real `key` column - see CostFactor.js), so existing `computed[
    // factor.key]` lookups (db/actions/productCost.js) are unaffected.
    // Exposed for the Visualizer's Production metric-category (total
    // machine time, cut distance - see calculator/configurationCost.js),
    // which needs these before they're divided back up across Machine
    // Wear/Utilities/CNC-labor's separate $ rates.
    cutDistanceIn: cutDistance,
    runTimeMin: runTimeMin,

    // Also not CostFactor keys (see the comment above) - the actual piece
    // count behind sheetBreakageWood/sheetBreakageGlass below, exposed for
    // the Visualizer's Pricing tab, which shows this count (auto-grid or
    // manual override, whichever is in effect) as those two rows'
    // Quantity, distinct from the dollar figure their cost math uses.
    piecesPerSheetWood: piecesPerSheetWood,
    piecesPerSheetGlass: piecesPerSheetGlass,
    tesserae: mosaicArea,
    mirrorGlass: mirrorGlassArea,
    woodenBase: woodenBaseArea,
    sheetBreakageWood: sheetBreakageWood,
    sheetBreakageGlass: sheetBreakageGlass,
    grout: mosaicArea,
    bom: bomCost,

    // Machine Wear (machine-category), Utilities (machine-category), and
    // CNC labor (labor-category) all derive from the same machine
    // run-time, in minutes - an operator is occupied, the machine is
    // wearing its bit, and it's drawing power, for exactly as long as
    // it's cutting. Machine Wear's rate ($/hr, from bitCostPerBit - see
    // db/actions/settings.js) and Utilities' rate ($/hr, from
    // powerDrawKw x electricityRatePerKwh) both get this same minutes
    // figure converted back to hours by convertToRateUnit() before
    // multiplying.
    machineWear: runTimeMin,
    utilities: runTimeMin,
    laborCnc: runTimeMin,
    laborDesign: LABOR_DESIGN_MIN,
    laborSanding: sandingRate > 0 ? (mosaicArea / sandingRate) * 60 : 0,

    // No general heuristic for "does this glass shape need hand-cutting" -
    // defaults to 0 (none assumed) and relies entirely on a per-product
    // override (ProductCostOverride.quantityOverride) when it applies. See
    // the 20260802000000-labor-glass-cost-factor.js migration.
    laborGlass: 0,
    laborGluing: gluingRate > 0 ? (mosaicArea / gluingRate) * 60 : 0,
    laborGrouting: groutingRate > 0 ? (mosaicArea / groutingRate) * 60 : 0,

    // Sorting/selecting tesserae pieces before they're glued down - same
    // mosaic-area-times-throughput-rate shape as Sanding/Gluing/Grouting
    // above. See the 20260805000000-labor-picking-cost-factor.js
    // migration.
    laborAssembly: assemblyRate > 0 ? (mosaicArea / assemblyRate) * 60 : 0,
    laborFinishing: LABOR_FINISHING_MIN,
  }
}
