// Class substrate facts shared by server and browser - the rules are in
// libs/classSubstrates.js.

// The substrate a class comes with, by the class's own SKU (its Live Class
// SKU without the date)
const INCLUDED = {CSMirror: 'MSMCi17', CSMandala: 'MSMMdSl21'}

export const classSkuOf = liveClass => liveClass?.sku?.split( '-' )[0] ?? null

// null when it's not known, or it's an online class: those students' aren't
// waiting for them at the studio
export const includedSubstrateSku = liveClass => liveClass?.locationType === 'online' ? null : INCLUDED[classSkuOf( liveClass )] ?? null

// The QuickBooks item a class invoice carries a substrate as:
// 'MSMOv1822' -> 'CUMOv1822'; any birdhouse base -> 'CUB'
export function upgradeSkuOf( product )
{
  const sku = product?.sku?.trim() ?? ''

  if( /^MSM-special$/i.test( sku ) )
    return 'CU-Special'

  if( /^MSB/i.test( sku ) )
    return 'CUB'

  return /^MSM/i.test( sku ) ? sku.replace( /^MS/i, 'CU' ) : null
}
