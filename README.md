# Mahlzeit

Week plan and shopping list for a household, as a Nextcloud app.

**In development.** What works today:

- Week plan: the next 7 or 14 days, several dishes per day, moved by drag and drop (press and hold on a phone)
- Ingredients of a dish go to the shopping list with one tap, leftovers can be planned for another day
- Shopping list, grouped by category in the order of your store
- Several shops, each with its own order of the categories. Every device remembers which shop it is in
- "2 kg potatoes" is split into item and amount
- Suggests what was bought before while typing, and has buttons for what is bought often
- Collects the dishes that were planned, to search, sort, change and plan them again. What the search does not find is added with one tap. Suggests them with their ingredients while typing
- Has ideas for days without a dish: what was not on the plan for two weeks, more often what is cooked often. One tap below the week plans it
- Takes title and ingredients from a recipe link, or from the [Cookbook](https://github.com/nextcloud/cookbook) app if it is installed. The link stays with the dish
- On Android the installed app is offered under "Share" in the browser: a shared recipe becomes a new dish on the next free day
- Adjusts the ingredients to the number of servings and shows what was rounded or could not be adjusted
- Pantry, if you switch it on under "Household": what is at home and where, in packs or only as in stock, low and empty. What runs out goes on the list
- Stocktaking, one place after the other, by hand or with the scanner. It shows the differences before it changes anything
- Scans barcodes with the camera: shopping goes to its place and off the list, empty packs are counted down. Several of the same need one scan and a number. A new barcode is named once, [Open Food Facts](https://world.openfoodfacts.org) suggests the name if it knows it. This can be switched off
- The category is guessed (English and German) and remembered when you change it
- Works without a connection: changes are kept on the device and sent later
- Shared with other Nextcloud accounts: invite somebody, everybody sees and changes the same week plan and list
- Changes show up on the other devices at once if the server has [notify_push](https://github.com/nextcloud/notify_push), otherwise within 20 seconds
- The week plan is a calendar, in the Calendar app and on phones that sync calendars with Nextcloud. It can only be read, and hidden in the Calendar app
- Can be installed on the home screen of a phone
- List or tiles, with a picture for common groceries and household items. You can choose another picture per item
- English and German

## Good to know

- Needs Nextcloud 35, and https for the offline part
- Install it on a phone from `https://<your cloud>/apps/mahlzeit/`
- Sharing needs the app installed with Chrome. An app that was installed earlier learns it by itself: Chrome looks for changes at most once a day when the app is opened, and updates it later while the phone charges on Wi-Fi. Removing and installing it again is faster
- iPhones do not offer web apps for sharing, paste the link into a new dish there
- iPhones send offline changes when the app is opened again, not in the background
- Signing out of Nextcloud removes everything from the device, also changes that are not sent yet
- Each account is in one household. Open items, the week plan and the pantry come along when somebody who was alone accepts an invitation
- Recipe links work with pages that carry recipe data for search engines, most do. Some sites refuse requests from servers, the link is kept then
- The scanner needs https and a camera. Without one, type the number below the bars
- Two phones without a connection that change the stock of the same product: the last one wins
- The account search follows the sharing settings of the server

## Development

See [AGENTS.md](AGENTS.md). Pictures: [credits](img/CREDITS.md). Scanner: [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) (MIT) with [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp) (Apache-2.0). Product names: [Open Food Facts](https://world.openfoodfacts.org) (ODbL). Licence: AGPL-3.0-or-later.
