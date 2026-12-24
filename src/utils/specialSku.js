// A Special SKU (ZM-Special, ZMCi24-Special, ...) stands for custom work:
// two of them on an Order are usually different pieces, told apart by
// their lines' descriptions. So its lines are never combined, where any
// other product has one line per Order. Shared by server and browser.
export const isSpecial = product => /-special$/i.test( product?.sku?.trim() ?? '' )
