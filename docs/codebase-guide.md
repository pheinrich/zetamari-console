# Reading the codebase

A guided tour of the Zetamari Console's code, for someone who wants to understand all of it. It goes one feature at a time, following the data from the database to the screen, because nearly every feature is built the same way. Learn the pattern on a small one and the rest go faster.

Each step ends with a checklist. Tick a question when you can answer it out loud without looking. If you can't, that's the part to reread.

## Contents

- [Before you start](#before-you-start)
- [The pattern](#the-pattern)
- [The main tables](#the-main-tables)
- [Step 1: The vocabulary](#step-1-the-vocabulary)
- [Step 2: One small feature, start to finish](#step-2-one-small-feature-start-to-finish)
- [Step 3: The main models](#step-3-the-main-models)
- [Step 4: The life of an order](#step-4-the-life-of-an-order)
- [Step 5: Products and costing](#step-5-products-and-costing)
- [Step 6: Everything else](#step-6-everything-else)
- [What to skip at first](#what-to-skip-at-first)
- [Things that may surprise you](#things-that-may-surprise-you)

## Before you start

- **Run it while you read.** `yarn dev` uses the development database (`DEV_DATABASE_URL`), so it's safe to click around and save things. Use a screen first, then read its code.
- **Don't explore with `yarn start`.** It runs in production mode, which uses the production database (`PROD_DATABASE_URL`).
- **Give each session one question**, such as "what happens when I click Accept?", and write down the answer in a few sentences.
- **Read the comments.** The long ones at the top of a file or function usually explain why it works that way.
- **Ask git when something looks odd.** `git log -p <file>` often has the reason.

## The pattern

| Layer | Where | What it does |
|---|---|---|
| Model | `src/db/models/` | Defines a table and how it connects to others |
| Actions | `src/db/actions/` | Reads and saves; checks that someone is signed in |
| Rules | `src/libs/` | Business rules, calculations, and talking to outside services |
| Page | `src/app/(dashboard)/(private)/<feature>/page.jsx` | Runs on the server and loads the data |
| Screen | The other files in that folder | Tables, forms and dialogs, which run in the browser |

Small features skip the rules layer, and their actions use the models directly. Smaller shared pieces live in `src/components/`, `src/hooks/` and `src/utils/`.

```mermaid
flowchart LR
  subgraph Browser
    Screen["Screen<br/>table, form, dialog"]
  end
  subgraph Server
    Page["Page<br/>page.jsx"]
    Actions["Actions<br/>src/db/actions"]
    Rules["Rules<br/>src/libs"]
    Models["Models<br/>src/db/models"]
  end
  DB[("MySQL")]

  Page -- "1. asks for data" --> Actions
  Page -- "2. passes it to" --> Screen
  Screen -- "3. saves through" --> Actions
  Actions --> Rules
  Actions --> Models
  Rules --> Models
  Models --> DB
```

A folder name in parentheses, such as `(private)`, groups pages without appearing in the web address. `(private)` adds the menu and the sign-in check. `(private-print)` has the sign-in check without the menu, for printed reports. `(blank-layout-pages)` holds the sign-in and password pages.

## The main tables

These diagrams leave out columns and minor tables. `||` means exactly one, `|o` or `o|` means at most one, and `o{` or `}o` means any number.

### Orders, from sale to shipment

```mermaid
erDiagram
  ChannelOrder |o--o{ InboundEmail : "arrived in"
  ChannelOrder ||--o{ ChannelOrderLine : "has"
  Product |o--o{ ChannelOrderLine : "matched to"
  LiveClass |o--o{ ChannelOrderLine : "matched to (class seats)"
  Person |o--o{ ChannelOrder : "customer"
  ChannelOrder }o--o{ Order : "accepted into"
  Person |o--o{ Order : "customer, staff"
  Order ||--o{ OrderProduct : "has"
  Product ||--o{ OrderProduct : "ordered as"
  Order ||--o{ Piece : "needs made"
  Product ||--o{ Piece : "made as"
  Piece ||--o{ PiecePhaseChange : "history"
  Order ||--o{ Shipment : "ships in"
  Shipment |o--o{ Piece : "claims"
  Shipment ||--o{ ShipmentLine : "carries"
  Product ||--o{ ShipmentLine : "shipped as"
```

### Products and what they're made of

```mermaid
erDiagram
  Product ||--o{ BillOfMaterial : "is made from"
  Product ||--o{ BillOfMaterial : "is a material in"
  Supplier |o--o{ BillOfMaterial : "chosen supplier"
  Supplier ||--o{ SupplierProduct : "sells"
  Product ||--o{ SupplierProduct : "bought as"
  Product ||--o{ ProductAlias : "also known as"
  Product ||--o| StockItem : "on hand"
  Product ||--o{ ProductImage : "shown by"
  Image ||--o{ ProductImage : "used in"
  Product ||--o{ ProductCostOverride : "adjusts"
  CostFactor ||--o{ ProductCostOverride : "adjusted by"
  Product ||--o| WoodenBaseInfo : "details, by type"
  Contour ||--o{ WoodenBaseInfo : "shapes"
  ShapeType ||--o{ Contour : "kind of"
```

`WoodenBaseInfo` stands in for a family: beads, tiles, mirror glass, picture frames and others each have their own `*Info` table.

### People, classes and shows

```mermaid
erDiagram
  Person }o--o{ Role : "has"
  Role }o--o{ Permission : "grants"
  Person ||--o{ CustomerSource : "found us through"
  Event |o--o{ CustomerSource : "met at"
  LiveClass ||--o{ LiveClassAttendee : "seats"
  Person |o--o{ LiveClassAttendee : "attends as"
  Location |o--o{ LiveClass : "held at"
  LiveClass |o--o{ BasicEvent : "scheduled as"
  Event |o--o{ BasicEvent : "scheduled as"
  BasicEvent }o--o{ Person : "participants"
```

## Step 1: The vocabulary

Learn the words first. The code uses them exactly.

**Read**

1. [`CONTEXT.md`](../CONTEXT.md), the glossary
2. [`docs/adr/`](adr/), the decision records, in order

Read the decision records as history. 0010 partly replaces 0001. 0008 removed capacity planning, so the scheduling described in 0003 to 0007 mostly isn't running today, though some of its columns remain.

**Check yourself**

- [ ] What's the difference between an Inbound Email, a Channel Order and an Order?
- [ ] What's a Piece, and how is it different from a Product?
- [ ] Which terms in the glossary are marked dormant or retired, and why?
- [ ] What does QuickBooks decide, and what does the console decide?

## Step 2: One small feature, start to finish

Permissions is the simplest feature that shows the whole pattern.

**Read**

1. `src/db/models/Permission.js`
2. `src/db/actions/permission.js`
3. In `src/app/(dashboard)/(private)/permissions/`: `page.jsx`, then `PermissionsListTable.jsx`, then `PermissionForm.jsx`
4. `src/utils/formSubmitHook.js`, which most forms use to check and save
5. `src/hocs/AuthGuard.jsx` and `src/app/(dashboard)/(private)/layout.jsx`, which wrap every private page

**Then try it alone** with Suppliers: `Supplier.js`, `actions/supplier.js`, and the `suppliers/` folder. It adds a detail page, an address and prices.

**Check yourself**

- [ ] What happens, file by file, between clicking Create Permission and seeing it in the list?
- [ ] Where is a missing name caught? (There's more than one place.)
- [ ] How does a failed save get back to the form?
- [ ] Why does each action check for a session when the layout already does?

## Step 3: The main models

Most other tables hang off these six. Keep [the diagrams](#the-main-tables) open.

**Read**, in `src/db/models/`

1. `Product.js`: things sold, materials, or both
2. `Person.js`: customers, staff and students in one table
3. `Order.js` and `OrderProduct.js`
4. `Piece.js`
5. `Shipment.js`, which also defines `ShipmentLine`
6. `ChannelOrder.js` and `ChannelOrderLine.js`

Connections between tables are declared at the bottom of these files, and sometimes in the file for the other table.

**Check yourself**

- [ ] Can you draw the orders diagram from memory?
- [ ] How does the code tell someone who can sign in from someone who's only a customer?
- [ ] Where do you look to find out when an order shipped? (It isn't a column on `Order`.)
- [ ] Why can one Channel Order belong to several Orders, and the reverse?

## Step 4: The life of an order

This is the heart of the console. Follow one order the whole way through.

```mermaid
flowchart TD
  A["Email arrives"] --> B["Stored as an Inbound Email"]
  B --> C{"New order?"}
  C -- "no" --> D["Kept, not parsed"]
  C -- "yes" --> E["Read into a Channel Order<br/>and matched to Products"]
  E --> F["Someone reviews it and clicks Accept"]
  F --> G["Order, with Pieces to make"]
  F --> H["Class seats, in a Live Class"]
  F -. "optional" .-> I["QuickBooks document"]
  G --> J["Pieces move through the Pipeline until Ready"]
  J --> K["Shipment: pick, pack, paperwork, hand off"]
```

### 4a. An email becomes a Channel Order

**Read**

1. `src/app/api/inbound/order-email/route.js`: where emails come in
2. `src/libs/channelOrders/ingest.js`: stores and processes them
3. `src/libs/channelOrders/index.js`: works out which channel sent it and whether it's an order
4. One channel's parser. `squarespace.js` is a good choice; leave the others until you need them.
5. `src/libs/channelOrders/matching.js`: matches SKUs to Products

**Check yourself**

- [ ] This address has no signed-in user. What protects it?
- [ ] What happens to an email the console can't read?
- [ ] What would you add to support a new sales channel?

### 4b. A Channel Order becomes an Order

**Read**

1. `src/app/(dashboard)/(private)/channel-orders/[id]/AcceptDialog.jsx`
2. `acceptChannelOrder` in `src/db/actions/channelOrder.js`
3. `src/libs/channelOrders/accept.js`, which does the work
4. `createOrder` in `src/db/actions/order.js`, the same thing for an order entered by hand

**Check yourself**

- [ ] What can stop an order from being accepted?
- [ ] Which products get Pieces, and which don't?
- [ ] What happens to an order that's only class seats?

### 4c. It's made

**Read**

1. `src/libs/pieceScheduling.js`: the phases, and their order
2. `src/db/actions/piece.js`: moves Pieces between phases
3. `src/app/(dashboard)/(private)/pipeline/`: start with `Pipeline.jsx`, then one panel at a time

**Check yourself**

- [ ] How do a kit's phases differ from a finished product's?
- [ ] What happens to stock when a Piece becomes Ready?

### 4d. It ships

**Read**

1. `src/utils/shipments.js`: the steps
2. `src/libs/shipments.js`: the rules
3. `src/app/(dashboard)/(private)/orders/[id]/OrderShipments.jsx` and the `shipments/` folder

**Check yourself**

- [ ] What are the four steps, and how does the code know which one a Shipment is on?
- [ ] How can one order ship in two boxes?
- [ ] When does a Piece stop being interchangeable with others like it?

### 4e. It reaches QuickBooks

**Read**

1. [Decision record 0010](adr/0010-accepted-channel-orders-start-their-quickbooks-documents.md)
2. `src/libs/quickbooksSales.js`: builds the document
3. `src/libs/quickbooks.js`: connects to QuickBooks

**Check yourself**

- [ ] Which channels become a Sales Receipt, an Estimate or an Invoice?
- [ ] If the order changes later, does the QuickBooks document change too?

## Step 5: Products and costing

This is the hardest part, so leave it until the pattern feels familiar.

**Read**

1. `src/libs/productInfo.js` and `src/db/actions/product.js`: products and their materials
2. `src/db/models/CostFactor.js` and `ProductCostOverride.js`
3. `src/libs/mirror.js`: turns a shape into geometry. Skim it for what each exported function returns; the maths can wait.
4. `src/libs/costFactors.js`: works out quantities of material, machine time and labor
5. `src/db/actions/productCost.js`: turns quantities into money
6. `src/app/(dashboard)/(private)/products/[id]/`: start with `page.jsx` and `ProductTabs.jsx`, then `ProductCostBreakdown.jsx`
7. `src/app/(dashboard)/(private)/calculator/`, the Visualizer: start with `page.jsx` and `MirrorCalculator.jsx`, then `configurationCost.js`

**Check yourself**

- [ ] Pick a product on screen. Can you explain where each line of its cost comes from?
- [ ] What's saved when someone overrides a cost, and what's worked out fresh each time?
- [ ] What does `cogsCostCacheStale` do, and what sets it?
- [ ] How does the Visualizer show a cost for something that isn't a Product yet?

## Step 6: Everything else

Take these in any order. Each follows the same pattern.

- [ ] **Home page:** `actions/dashboard.js`, `src/views/dashboards/home/`
- [ ] **Customers and users:** `actions/person.js`, `customers/`, `users/`, `roles/`
- [ ] **Classes:** `actions/liveClass.js`, `live-classes/`, `libs/channelOrders/classSeats.js`
- [ ] **Shows and calendar:** `actions/event.js`, `actions/basicEvent.js`, `events/`, `calendar/`
- [ ] **Stock:** `actions/stock.js`, `libs/stock.js`, `stock/`
- [ ] **Contours:** `actions/contour.js`, `contours/`
- [ ] **Images:** `actions/productImage.js`, `src/components/images/`
- [ ] **Inbound emails:** `channel-emails/`
- [ ] **Settings:** `actions/settings.js`, `settings/`
- [ ] **Signing in:** `src/libs/auth.js`, `src/app/api/login/route.js`, `src/libs/googleSignIn.js`, `src/views/Login.jsx`
- [ ] **Forgot password:** `actions/passwordReset.js`, `src/libs/passwordResetToken.js`, `src/libs/email.js`
- [ ] **Outside services:** `etsyApi.js` and `faireApi.js` in `src/libs/channelOrders/`

In this list, `actions/` means `src/db/actions/`, `libs/` means `src/libs/`, and a bare folder name is under `src/app/(dashboard)/(private)/`.

## What to skip at first

- **`src/@core`, `src/@menu`, `src/@layouts`:** the Materio template's layout, menu and theme code.
- **`src/db/seeders`:** starting data. It's most of the repo's lines and teaches you little.
- **`src/db/migrations`:** the history of the tables. Read one when a model's comment points to it.

## Things that may surprise you

- **Permissions aren't enforced yet.** Roles and Permissions can be edited, but the console only checks that someone is signed in.
- **`sequelize.sync()` is in almost every action,** but only the first call does anything. `src/db/sequelize.js` explains why. Table changes are made only through migrations.
- **A file that starts with `'use server'` can only export async functions.** That's why some constants live in separate files, such as `src/db/costingInclude.js`.
- **`src/lib` and `src/libs` are different folders.** `lib` holds only the sign-in setup.
- **`Event` and `BasicEvent` are different things.** An Event is a show; a BasicEvent is a block of time on the calendar.
