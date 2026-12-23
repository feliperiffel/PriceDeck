# PriceDeck

Experimental. This version registers products and prices. Search and the shopping list come next.

## Add a product

1. In **+ Add**, scan the barcode, take a photo of it, or type the barcode or the name.
2. Check the details. PriceDeck only asks for what no source knows.
3. Confirm the group. A group holds products you would buy in place of each other, and its prices
   are compared per kg, litre or unit.
4. If you want, add the price, the store and your rating, then save.

The live camera needs an HTTPS address. On other connections PriceDeck uses photos.

## Access

PriceDeck asks for no access to your Home Assistant configuration, devices or entities.
It opens no port on your network and is only reachable through Home Assistant.

## Data

- Everything is stored in the app's own data folder and is part of Home Assistant backups.
- Uninstalling the app deletes its data.
- When you scan a new product, its barcode is sent to Open Food Facts and, if needed, to UPCitemdb.
  Product photos are loaded by your phone from the addresses these sources return.
