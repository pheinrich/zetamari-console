---
status: accepted
---

# Customer-facing access is an unauthenticated Design Link, not a portal

Customers (wholesale and retail) need to view product visualizations and pricing for consultative/estimation purposes. We decided v1 exposes this via a staff-generated Design Link — an unauthenticated, optionally password-protected URL scoped to one product's visualization and the viewer's price tier — rather than building customer accounts/login.

We chose this over a full customer portal because a portal is a substantially larger investment (customer auth, account management, a permanently-exposed authenticated surface) that isn't yet justified — the near-term need is "staff shares a specific design with a specific customer during a sales conversation," not standing self-service access. This may evolve into a portal-like experience later; if so, that's a new decision, not an extension of this one, since it changes the trust/security model (standing accounts vs. ephemeral scoped links).

## Built as Proposals (2026-12-29)

What was built is the Proposal: a whole Visualizer lightbox rather than one product, with no password (its link is unguessable, and can be turned off). The price level is chosen for each Proposal rather than taken from the customer.

Since the page is open to anyone with the link, its figures are worked out on the server, and `publicProposal()` in `src/libs/proposals.js` is the only thing that decides what a browser gets: finished shapes, the values that are turned on, already formatted, and each piece's notes. Notes are kept as a document of allowed parts, never as HTML, so they can't carry markup onto the page. Rates, markup, cost of goods and the customer never leave the server, nor does the wholesale price of a retail Proposal. That is why a client's change of size or configuration is a request to the server, unlike in the Visualizer, and why the server, not the page, enforces which dimensions may change. A client who may change sizes can still learn how price follows size.

Each Proposal stores the contours, settings and cost factors behind its figures. The alternative, working them out from current ones, would have changed the price on a proposal a client had already been sent.
