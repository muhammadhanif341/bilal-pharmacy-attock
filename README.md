# Bilal Pharmacy online store

*Where Health Meets Care.* Online store with home delivery and an admin panel for Bilal Pharmacy, Burq Road, Attock.

## Start the store

You need [Node.js](https://nodejs.org) 22.13 or newer. There is nothing else to install.

Open a terminal in this folder and run:

```powershell
node server.js
```

| What | Address |
| --- | --- |
| Store (for customers) | http://localhost:3000 |
| Admin panel (for staff) | http://localhost:3000/admin |

Keep the terminal window open. Press `Ctrl + C` to stop the store.

## First sign in to the admin panel

The first time the store starts, it creates a password and saves it in `data/ADMIN-LOGIN.txt`. Sign in with it, then set your own in **Settings**. The file is deleted when you do.

## Before real customers use it

1. **Fix the prices.** Only the two Jenpharm serum prices came from your Instagram. All other prices are estimates. In the admin panel open **Products** and choose the **Sample price** filter.
2. **Replace the photos.** Choose the **Needs own photo** filter and upload your own picture for each one.
3. **Set the stock** of each product to what you really have.
4. **Check Settings:** delivery areas and charges, the free delivery amount, opening and closing hours, and bank account details.
5. **Read [RULES-AND-REGULATIONS.md](RULES-AND-REGULATIONS.md)** and change anything that does not match how your shop works. The store shows this file on its Rules page.

## Daily use

1. A new order appears under **Orders**.
2. Call or WhatsApp the customer to confirm it.
3. If it has a prescription medicine, a pharmacist must check the prescription before the order can be confirmed.
4. Move it along: Confirmed, Packed, Out for delivery, Delivered. Cancelling an order puts its items back in stock.

## Backup

Everything you enter (products, orders, settings, uploaded photos) is in the `data` folder. Copy that folder regularly to a USB drive or cloud storage. Do not share it: it holds customer details and prescriptions.

## Putting it online

On your own computer the store is only visible to that computer. To make it public you need a host that runs Node.js and has a **permanent disk**, so orders are not lost on restart.

| Setting | Value |
| --- | --- |
| Start command | `node server.js` |
| `HOST` | `0.0.0.0` |
| `PORT` | usually set by the host |
| `DATA_DIR` | a folder on the permanent disk |
| `ADMIN_PASSWORD` | a long password of your own, used on the first start only |
| `TRUST_PROXY` | `1` if the host puts a proxy in front of the app |

Use HTTPS (most hosts provide it).

### On Vercel

Vercel keeps no files, so there the store needs an online database. It works with [Turso](https://vercel.com/marketplace/tursocloud), which has a free plan.

1. In the Vercel project, add the **Turso Cloud** integration and connect a database to the project. It adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for you.
2. Under **Settings > Environment Variables**, add `ADMIN_PASSWORD`: a long password of your own (8 characters or more).
3. Deploy again. The first visit fills the empty database with the categories and starting products.

Orders, reviews, settings and uploaded photos are then kept in that database. It is separate from the `data` folder on your computer: the two do not copy to each other, so use one of them for real orders.

Without a database the Vercel copy runs as a showcase: customers browse, and send orders and reviews on WhatsApp. To see that mode on your own computer, set `SHOWCASE=1` before starting.

## For developers

```powershell
node --test
```

| Folder or file | Contents |
| --- | --- |
| `server.js` | Web server and routes |
| `lib/` | Database, sign in, store API, admin API, starting product list |
| `public/` | Store pages, admin panel, images |
| `test/`, `test-helpers/` | Tests, and a stand-in for the online database |

Photo credits for the placeholder pictures are in `public/images/stock/CREDITS.txt`.
