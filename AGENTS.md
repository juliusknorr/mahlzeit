# Mahlzeit

Nextcloud 35 app. PHP 8.3, Vue 3 with TypeScript, `@nextcloud/vue`.

## Commands
- Setup: `npm ci`, `composer install`
- Build: `npm run build` (writes `js/`, `css/` and `dist/`, never edit or commit them)
- Check: `npm run lint`, `npm run typecheck`, `npm test`, `composer cs:check`, `composer psalm`, `make manifest`
- PHP tests need a Nextcloud with the app installed: as `www-data` in `<server>/apps/mahlzeit` run `php vendor/bin/phpunit -c tests/phpunit.xml`. `NEXTCLOUD_ROOT` if the app is mounted from elsewhere
- Browser tests: `NEXTCLOUD_URL=... npm run e2e`, accounts `anna` (German) and `ben` with `Test-Pass-123`. `PRETTY_URLS=1` if the server has no `/index.php/` in its links. `.github/workflows/checks.yml` shows the whole setup
- Real time with the real notify_push: `scripts/real-time.sh` (docker, not part of CI). Run it after changes to `src/live.ts` or `lib/Service/PushService.php`
- Pictures: edit `src/pictureWords.ts` (items and dishes have their own words), own drawings are `scripts/pictures/<name>.svg` (CC0, copy new ones to [grocery-icons](https://github.com/juliusknorr/grocery-icons)) and come before the sets, then `npm run pictures` (writes `img/pictures.webp` and `src/pictures.json`, both are committed)
- Package: `make package` from a clean checkout

Do not claim a suite passes that could not run.

## How the sync works
- `src/store.ts` is the client, `lib/Service/SyncService.php` the server. One endpoint, `POST /ocs/v2.php/apps/mahlzeit/api/v1/sync`
- Changes set values, they never add up, so sending one twice is harmless. Keep it that way
- Every write raises the revision of the household, which also locks it. Devices ask for everything after the last revision they know
- An account is in exactly one household (`HouseholdService`). Joining moves it there, items and dishes keep their ids so changes still waiting on a device fit
- The server skips changes it does not understand. Refusing them would block the queue of a device for good
- After every committed write `PushService` sends an empty signal to all members, `src/live.ts` then syncs. Signals can get lost, so the app keeps polling, rarely with push and every 20 seconds without. New endpoints that write have to call it too
- Removed rows stay with `deleted_at`, other devices need to hear about them, and they remember the category of a name
- Leftovers are a dish with `leftovers_of`. They go with the original: the server marks them as removed, the device hides them by itself
- Items made from ingredients have an id derived from dish and text (`deriveId` in `src/id.ts`), so adding them twice gives one set. Never change how it is made
- A new type needs its own list in the answer. `upgradeBase` in `src/db.ts` fetches everything again when the version before has skipped it

## Views
- Every view has its own address (`src/router.ts`). A new one has to be added to the route in `PageController::index` and to `resources/service-worker.js` too, otherwise a reload fails
- `/` stays the start address and leads to the view the device has used last. Sidebars have no address
- Installed (`display-mode: standalone`) the bar of Nextcloud is hidden, see `src/App.vue`. Nothing may be reachable only through it

## Shops
- One list for all shops, a shop is only an order of the categories (`src/shops.ts`). With fewer than two shops nothing of it shows
- The shop `first` uses the positions of the categories, so versions without shops keep working. Its own `order` is never read
- `order` and `off` of a shop are saved as a whole, the last one wins. Merging the moves of two people would give an order nobody wanted

## Pantry
- `src/pantry.ts` holds the rules, the server only stores. Hidden until the setting `pantry` is `on`, switching it off keeps everything
- Types: `place`, `product`, `barcode` (the id is the number, 12 digits get a leading zero), `stock` (one product in one place) and `setting` (the id is its name)
- The id of a stock is derived from product and place, so two devices mean the same row. After two households became one it can be another, so look it up by product and place
- A stock has packs and a level, both are saved with every change. That way a household can switch between them
- `SyncService::copyPantry` is the only place that adds packs up, it runs once in the transaction of joining
- Two phones that name the same new product without a connection make two of it. Ids derived from the name would be worse, after renaming they mix up the stock of two products
- Pantry changes still waiting on a second phone are lost when its account joins a household, like those to categories and shops: their ids may belong to something else there
- Stocktaking only takes notes, next to the queue in `src/db.ts`. The stock changes in `finishStocktaking`, new products and barcodes are saved at once. A note counts only as long as the stock is what it was then
- Names for new barcodes: `ProductNames` asks Open Food Facts through `RecipePage::load`, from the server and only with the number and the language. It is only a suggestion in the field, most answers are "not known". They allow 15 requests a minute for one address, so do not ask for more than one barcode at a time
- `src/scanner.ts` is the same for all browsers, iPhones have none of their own. It needs the camera and wasm allowed in `PageController::index`, and its file in the offline cache (`src/offline.ts`, `resources/service-worker.js`)

## Week plan
- `src/drag.ts` lets Sortable move the elements, then puts them back before the data changes. Vue must not render the week in between (`held` in `WeekPlan.vue`)
- Days are text like `2027-01-31`, always from the clock of the device, never through UTC

## Dishes
- A dish without a day is in the collection (`DishList.vue`), every other one is in the plan. Code that goes over all dishes has to decide which it means
- Planning copies. Changes in the plan count for that day, the collection changes only in its own view or with "Keep these changes for next time". `collectDish` adds new titles when the sidebar closes and fills in what was empty
- Titles link the two, without regard to upper and lower case. Suggestions and ideas only offer what is in the collection
- The ideas below the week are drawn for today and not for the free day they go to, otherwise all buttons change after every tap

## Calendar
- `lib/Dav/` is a calendar plugin of the dav app (`sabre` in `appinfo/info.xml`), it builds the events from the dishes on every request. `OCP\Calendar\ICalendarProvider` has no ETag and no sync token, phones need both
- The dav app asks for it in every request for calendars. Errors in `fetchAllForCalendarHome` are caught, otherwise nobody sees any calendar
- The sync token has to change with everything that is in an event. Something new besides dishes belongs in `getSyncToken`, and two requests without a change have to give the same text

## How recipes are read
- `lib/Service/RecipePage.php` loads pages strangers control. Keep the address protection of the Nextcloud client on, and the limits for size, time and redirects. Neither the client nor the log learns what went wrong in detail
- `lib/Service/RecipeParser.php` reads only schema.org JSON-LD, it never guesses from the text
- The Cookbook app is asked from the browser with the session of the account (`src/recipe.ts`), so its own permissions apply

## Sharing from other apps
- `PageController::manifest` is the manifest of the theming app plus `share_target`, `src/share.ts` puts it in place of the linked one. `start_url` must stay, it is the identity of installed apps
- Any page can link to the app with these parameters. So a shared dish is saved only by a button, and the recipe loads by itself only in an installed app
- The parameters leave the address at once. They come back only while the session has ended, for the way through the login

## Servings
- `src/servings.ts` is the only place that calculates with amounts, its rules are the tables at the top. A wrong amount is worse than none: if it is not certain what a number means, the line stays and is shown to be checked. New rules need lines in the table of `tests/js/servings.spec.ts`
- There is no second set of amounts: the text is what goes on the list. `scaling` of a dish has the original lines only to go on from there, and the server forgets it when the ingredients come without it
- Ingredients and servings are always sent together. The server takes ingredients without servings as "unknown", they come from an older version

## Rules
- Texts go through `t()` or `$this->l->t()`. Add the German text to `l10n/de.json`, then `npm run l10n` (the other files in `l10n/` are generated). Avoid "du" and "Sie"
- Starter category ids in `SyncService` and the words in `src/categories.ts` belong together
- Migrations that ran on a server are never changed, add a new one and raise the version
- `src/db.ts` protects the database and our local storage from the cleanup Nextcloud does when a session ends. Browser tests cover it

## Known debt
- Removed rows are never purged yet
- Two writes at the same moment can fail on SQLite ("database is locked"), the device tries again
