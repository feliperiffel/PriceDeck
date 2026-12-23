# PriceDeck

Experimental. This version only checks that PriceDeck works on your phone.

## Access

PriceDeck asks for no access to your Home Assistant configuration, devices or entities.
It opens no port on your network and is only reachable through Home Assistant.

## Data

- Everything is stored in the app's own data folder and is part of Home Assistant backups.
- Uninstalling the app deletes its data.
- When you check a product, its barcode is sent to Open Food Facts and, if needed, to UPCitemdb.
  Product photos are loaded by your phone from the addresses these sources return.
