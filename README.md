# Mahlzeit

Week plan and shopping list for a household, as a Nextcloud app.

**In development.** What works today:

- Shopping list, grouped by category in the order of your store
- "2 kg potatoes" is split into item and amount
- Suggests what was bought before while typing, and has buttons for what is bought often
- The category is guessed (English and German) and remembered when you change it
- Works without a connection: changes are kept on the device and sent later
- Shared with other Nextcloud accounts: invite somebody, everybody sees and changes the same list
- Can be installed on the home screen of a phone
- English and German

Next: updates in real time, the week plan.

## Good to know

- Needs Nextcloud 35, and https for the offline part
- Install it on a phone from `https://<your cloud>/apps/mahlzeit/`
- iPhones send offline changes when the app is opened again, not in the background
- Signing out of Nextcloud removes everything from the device, also changes that are not sent yet
- Each account is in one household. Open items come along when somebody who was alone accepts an invitation
- The account search follows the sharing settings of the server

## Development

See [AGENTS.md](AGENTS.md). Licence: AGPL-3.0-or-later.
