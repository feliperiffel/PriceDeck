# PriceDeck

Experimental. This version registers products, compares prices and keeps a shared shopping list.

## Add a product

1. In **+ Add**, scan the barcode, take a photo of it, or type the barcode or the name.
2. Check the details. PriceDeck only asks for what no source knows.
3. Choose the group, or create it if it does not exist. A group holds products you would buy in
   place of each other, and its prices are compared per kg, litre or unit.
4. If there is no photo, tap the square with the camera to take one. Drag the corners
   to keep only the product, and turn the photo if needed.
5. Add the price and, if you want, your rating. Each one has its own button. For a new product,
   either of them also saves the product. A store that is not on the list can be created there.
6. To rate, touch a star. Slide without letting go to adjust it, or type the number.

## Search

Type a name, group, tag or barcode, or scan it. What you scan, or tap in the results, goes to the
top of **Recent**, so you can look up several products and groups in a row. Tap a product there to
open it, where you can edit it and add a price or a rating. Tap a group to compare its prices. The
price history, at the end of the product, is where a wrong price can be deleted.

The live camera needs an HTTPS address. On other connections PriceDeck uses photos.

## List

Everyone at home shares one list. Its items are groups, so each one shows the cheapest product per
kg, litre or unit, with its store and price.

- Type in **Add to the list** to find a group or a product. A name that does not exist is added too,
  and can get its products later. Products and groups also have a **+ List** button.
- Tap the photo when you get an item. It is crossed out and goes to the end. **Clear checked items**
  removes them all.
- Tap the rest of the row to compare the prices of the group, or to remove it from the list.
- Tap **Source** to choose the store you are in. What is cheapest there goes to the top and the rest
  fades. The prices stay the same.
- Without a signal you can keep using a list that is already open. The changes are sent when the
  connection returns. Opening PriceDeck needs a connection.

## Groups and duplicate barcodes

**Menu > Groups** lists every group. Create one before it has products, or open one to change its
name, photo and description. The photo and the description are optional. Only a group without
products can be deleted.

Each barcode belongs to only one product. When you add another product with the same barcode, it is
saved without it and both show a warning. In **Menu > Duplicate barcodes**, choose which one keeps it.

## Sources

On a computer, **Sources** shows where unknown barcodes are looked up, in order. You can change the
order, pause a source, or make it only suggest.

To add a source, it must have an address that answers a barcode with JSON:

1. Choose **New source** and paste the address, with `{barcode}` in place of the barcode. If the
   source gives you an access key, type it in its field and write `{key}` where it goes.
2. Test it with a barcode the source knows. PriceDeck guesses where each thing is.
3. Correct the fields if needed, and save. A new source goes to the end and only suggests, until you
   change that.

Only public `https://` sites are accepted. The key is saved in the PriceDeck database, so it is also
in its backups. Check the terms of each source before using it. Prices are not read from sources.

## Friends

On a computer, **Friends** shares products and prices with someone who has their own PriceDeck. You
exchange files, by any app you like. Neither Home Assistant is opened to the other.

1. Each person copies **Your code** and sends it to the other. The code is not a secret.
2. Each person adds the other with **New friend** and pastes the code.
3. Call each other and compare the numbers on both screens. If they are the same, confirm. If not,
   someone changed a code on the way: remove the friend and start again.
4. **Create file** makes a file that only this friend can open. They choose it in **Receive a file**.

It works in one direction: your friend only sends something back if they create a file for you. A new
file replaces the one before, and an older one is refused.

- **Goes:** products, barcodes, photos, tags, groups, and the latest price of each store with its day.
  Photos are included up to 8 MB in total, starting with the products changed last.
- **Stays:** ratings, notes, the shopping list, names of people, recent searches and source keys.

What you receive stays apart from your data. It fills in barcodes you do not have, as one of the
**Sources**, and shows **Friends' prices** in products of the same barcode or group name. Removing a
friend erases what they sent, but they keep what you already sent.

Your private keys are in the PriceDeck data folder and in its backups, so keep those private.

## Real and test data

**Menu > Database** changes this device to a separate test database, with a yellow bar at the top.
Nothing done there touches the real data, and other devices are not affected. You can copy the real
data to it, or erase it.

The same place can erase all the real data, for everyone. It asks you to type a word first. Only a
Home Assistant backup brings the data back, so make one before.

## On a computer

A wide window shows the tabs on the left and the product next to the search results. It also has the
**Data** page, which shows the tables of the database and saves them as CSV. That page only reads, and
anyone who can open PriceDeck can see it. Phones do not show it.

## Access

PriceDeck asks for no access to your Home Assistant configuration, devices or entities.
It opens no port on your network and is only reachable through Home Assistant.

## Data

- Everything is stored in the app's own data folder and is part of Home Assistant backups.
- Uninstalling the app deletes its data.
- When you scan a new product, its barcode is sent to Open Food Facts and, if needed, to UPCitemdb.
  Their photos are first loaded from the addresses these sources return. After you save the product,
  PriceDeck copies its photo to its own data folder.
- Photos you take are reduced and stored in the app's own data folder. They are not sent anywhere.
