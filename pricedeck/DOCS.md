# PriceDeck

Experimental. This version registers products and compares prices. The shopping list comes next.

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
  Their photos are loaded by your phone from the addresses these sources return.
- Photos you take are reduced and stored in the app's own data folder. They are not sent anywhere.
