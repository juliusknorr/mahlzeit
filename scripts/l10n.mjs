/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * l10n/de.json is written by hand, this makes the other files Nextcloud loads from it.
 * The texts avoid "du" and "Sie", so German (de) and formal German (de_DE) are the same.
 */

import { readFile, writeFile } from 'node:fs/promises'

const json = await readFile('l10n/de.json', 'utf8')
const { translations, pluralForm } = JSON.parse(json)
const script = `OC.L10N.register("mahlzeit", ${JSON.stringify(translations, null, '\t')}, ${JSON.stringify(pluralForm)});\n`
await Promise.all([
	writeFile('l10n/de_DE.json', json),
	writeFile('l10n/de.js', script),
	writeFile('l10n/de_DE.js', script),
])
