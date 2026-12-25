# Changelog

## 0.7.0

- New on computers: **Friends**. Share your products and latest prices with a friend who also has
  PriceDeck, by exchanging encrypted files. No password, open port or access to Home Assistant.
- Barcodes you do not have yet are filled in with what a friend sent, and their prices appear apart
  from yours.
- The database changes in this version. A copy of the previous one is kept automatically.

## 0.6.0

- New on computers: **Sources**. Choose the order in which products are looked up, pause a source, or
  let it only suggest.
- Add a source without programming, if it answers a barcode with JSON: paste its address, test it with
  a barcode and point at the name, quantity and other fields. Access keys are never shown again.
- Stores can be renamed or taken out of use there. Their prices are kept.

## 0.5.0

- New in Menu: **Groups**. Create a group before it has products, and give any group a photo and a
  description. Both are optional. The photo also shows in the shopping list.
- New in Menu: **Duplicate barcodes**. Each barcode belongs to one product. When it is also read for
  another one, both appear there and you choose which keeps it.
- Reading a barcode that is already registered in **+ Add** now says so. If it is another product,
  you can add it from there. Products with a duplicate barcode show a warning.
- The database is updated on the first start, and a copy of the old one is kept. To go back to an
  older version, restore a backup.

## 0.4.3

- The field you are typing in always stays visible above the keyboard, with its label and options.
- On phones, the tabs at the bottom hide while the keyboard is open.

## 0.4.2

- The button to remove from the list only appears in a group opened from the list.
- Product photos are much smaller, so they are sent faster. Photos taken before keep their size. To
  shrink one, edit the product, tap the photo, choose **Crop this photo** and save.

## 0.4.1

- The list is now a table with the item, the store and the best price.
- Tap the photo to check an item. It is crossed out and goes to the end of the list.
- Tap **Source** to choose the store you are in. What is cheapest there goes to the top and the rest
  fades. Prices no longer change with the store.
- A group opened from the list has a button to remove it from the list.

## 0.4.0

- Shopping list, shared by everyone at home. Each item is a group and shows its best price and the
  store. Tap the circle when you get it, or the row to compare the prices.
- Choose a store on the list to see the best prices there.
- Add a group, a product or just a name to the list. Products and groups have a **+ List** button.
- The list keeps working without a signal while PriceDeck is open, and sends the changes later.
- Each product has only one photo: a new one replaces the old one.
- Photos from the sources are copied to your database, so they also show without internet.
- New in Menu: a separate test database, and an option to erase all data.
- The database is updated on the first start, and a copy of the old one is kept. To go back to an
  older version, restore a backup.

## 0.3.8

- Crop and turn a product photo right after taking it. A photo you took before can be cropped too:
  edit the product and tap the photo.

## 0.3.7

- Search: tapping a group in the results also ends the search and brings the group to the top of
  Recent, with its best price. Tap it there to compare its products.
- Product photo: when adding or editing, tap the square to take a photo. If there is already one,
  PriceDeck asks first.
- Computers get their own layout: tabs on the left, and the product next to the search results.
  Phones keep the same four tabs.
- New Data page, only on computers: shows the tables of the database, with search, sorting and CSV
  download. It cannot change anything.
- The database is updated on the first start, and a copy of the old one is kept. To go back to an
  older version, restore a backup.

## 0.3.6

- The rating card shows every rating and note that was given, newest first, including the ones
  given before this version. The average still uses only the latest rating of each person.

## 0.3.5

- Search: tapping a result ends the search and brings the product to the top of Recent, the same as
  scanning it. Tap it there to open it.

## 0.3.4

- One product page for Search and + Add, made of the same four cards: product, group, price and rating.
- Prices and ratings can be added right from Search.
- Groups and stores are searched first, and created only when they do not exist. A store that was
  not on the list, such as one you visit for the first time, is saved with its price.
- Stars work as a slider: touch one to choose it, and slide without letting go to adjust by 0.1.
- A product can have several barcodes, which can be added and removed.
- Tags are added and removed one by one.

## 0.3.3

- New logo and icons.
- Each version now opens at its own address, so phones that still showed the old screens get the
  new ones without clearing any cache.

## 0.3.2

- Fixed: phones could keep showing the old screens after an update.
- When PriceDeck is updated while it is open, it offers to load the new version.

## 0.3.1

- Search: scanning a product no longer leaves the screen. It goes to the top of Recent, with the
  older ones below. Tap a card to open the product.
- Recent now holds what each person looked up. It starts empty.
- The camera opens in a small popup, the same on every screen, with photo and light buttons.
- Simpler product cards, the same in Search and + Add.

## 0.3.0

- New Search screen: find products and groups by name, tag or barcode, with the best price,
  the price per unit, the rating and the latest note.
- Product details with each person's rating, the group comparison and the price history.
- A wrong price can be deleted from the price history.
- Prices older than 30 days are pointed out.

## 0.2.1

- Tapping + Add opens the camera right away.
- Price and rating have their own send buttons and always start empty.
- A saved product shows only the name of its group. Edit opens the fields and has its own Save.
- Scanning a saved product shows the prices of its group before you type anything.
- Sending a price or rating no longer rewrites the product.

## 0.2.0

- New + Add screen: scan, confirm, choose the group and save, with optional price and rating.
- Asks only for what the sources do not know, and suggests the group.
- Compares the prices of the group per kg, litre or unit after saving.
- Adds the Search, List, + Add and Menu tabs. Search and List arrive in the next versions.
- The setup check is now inside Menu.

## 0.1.1

- Live camera: uses the main lens, continuous focus, zoom and higher resolution, and takes
  automatic photos when the image is not sharp enough.
- Adds a guide frame, a light button and camera details to the report.

## 0.1.0

- First installable version: checks the camera, the Home Assistant user and the product sources.
