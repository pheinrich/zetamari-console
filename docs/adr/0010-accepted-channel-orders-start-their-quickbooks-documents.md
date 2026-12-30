---
status: accepted
---

# Accepted channel orders start their QuickBooks documents

Supersedes docs/adr/0001's "the console does not sync order data back into QBO". QuickBooks Online is still the system of record for accounting. What changes is that its sales documents no longer have to be typed in by hand from each channel's email. When a Channel Order is accepted, the console can start its QuickBooks document:

- **Squarespace** becomes a Sales Receipt. If the order has class seats, it becomes an Invoice instead, with the payment Squarespace took recorded against it.
- **Etsy** becomes a Sales Receipt.
- **Every other channel** (Faire, IndieMe, Houzz, Artful Home, the galleries) becomes an Estimate, which is invoiced in QuickBooks when the order ships.
- **An Order entered by hand** becomes an Invoice, to be paid later (added 2026-12-17, see below).

The console fills in what the channel told it: customer, addresses, email, date, items by SKU, price, discount, shipping, class (Retail or Wholesale, WA or out of state), ship via, payment method, deposit account and reference numbers. QuickBooks numbers the document and computes the sales tax (Automated Sales Tax, from the ship-to). The document is only started: people still check and finish it in QuickBooks, and QuickBooks' version is the one that counts. The console keeps only links (type, id, number) and never updates a document. It reads back one thing: the invoices made from its estimates (see 2026-12-28 below).

We chose this over a full two-way sync because the pain was retyping, not reconciling. A one-way, one-time push keeps QuickBooks authoritative and the console free of accounting state. It also means a document doesn't follow later changes to the order: unaccepting leaves it in QuickBooks, to void there if it's no longer wanted, and a split or combined Order doesn't change it.

Data still flows from the console to QuickBooks only. The QuickBooks history import (2026-12) was a one-time backfill.

## Orders entered by hand (2026-12-17)

An Order entered by hand had no sale behind it: Order lines carry no prices, by design, so there was nothing to build a document from. Rather than building documents from Orders (which split and combine, while a document follows one payment), starting its Invoice from the Order's page records a **Direct Sale**: a Channel Order on the `direct` channel, made from the Order's lines at the customer's price tier. Every QuickBooks document is still made from a Channel Order, and every Order page can start the documents of the sales behind it.

## Invoices made from estimates (2026-12-28)

An Estimate is invoiced in QuickBooks when the order ships, so a link to the Estimate alone never reached what was billed. The console now looks up the Estimates that have no Invoice yet, once a day (`/api/cron/quickbooks`, a Vercel cron that needs `CRON_SECRET`) and when someone clicks "Check QuickBooks", and links the Invoices QuickBooks says were made from them. It copies only their id and number, no amounts or status, and writes nothing to QuickBooks. (It looks up the invoices of class seats entered by hand the same way. Unlinking a document also asks QuickBooks, whether it's really been deleted or voided.) A sale therefore has any number of documents (`QuickBooksDocs`) rather than one.

## Documents made in QuickBooks (2026-12-29)

A sale entered in QuickBooks before the console knew of it could only be started a second time. It can now be linked by its document's number, looked up in QuickBooks live (never in the imported history) and confirmed by a person, who is warned when its customer differs or another sale is linked to it; one document can cover several sales, so neither blocks. These links are marked `linkedByHand`, and unlinking one doesn't require deleting the document, as it does for one the console started, where forgetting a live document would invite a duplicate.
