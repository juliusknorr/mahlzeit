# Mahlzeit

Week plan and shopping list for a household, as a Nextcloud app.

**In development.** What works today:

- Shopping list, grouped by category in the order of your store
- "2 kg potatoes" is split into item and amount
- The category is guessed (English and German) and remembered when you change it
- Works without a connection: changes are kept on the device and sent later
- Can be installed on the home screen of a phone
- English and German

Next: updates in real time, sharing with other accounts, the week plan.

## Good to know

- Needs Nextcloud 35, and https for the offline part
- Install it on a phone from `https://<your cloud>/apps/mahlzeit/`
- iPhones send offline changes when the app is opened again, not in the background
- Signing out of Nextcloud removes everything from the device, also changes that are not sent yet
- Each account has its own list until sharing is there

## Development

See [AGENTS.md](AGENTS.md). Licence: AGPL-3.0-or-later.
