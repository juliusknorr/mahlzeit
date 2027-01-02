/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Draws all pictures of src/pictureWords.ts into one image, so it is loaded once and is there offline.
 * Both results are committed, the build does not need this script.
 */

import iconito from '@iconify-json/iconito/icons.json' with { type: 'json' }
import noto from '@iconify-json/noto/icons.json' with { type: 'json' }
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import process from 'node:process'
import sharp from 'sharp'
import { DISH_WORDS, PICTURE_WORDS } from '../src/pictureWords.ts'

const SIZE = 128
const MARGIN = 4
const COLUMNS = 14

/** Names that differ from ours, iconito calls its muffin a sweet croissant */
const SET_NAMES = { muffin: 'croissant-sweet', berries: 'blueberries', pumpkin: 'jack-o-lantern' }

async function toSvg(name) {
	const own = `scripts/pictures/${name}.svg`
	if (existsSync(own)) {
		return readFile(own, 'utf8')
	}
	for (const set of [iconito, noto]) {
		const key = SET_NAMES[name] ?? name
		const icon = set.icons[key] ?? set.icons[set.aliases?.[key]?.parent]
		if (icon) {
			const width = icon.width ?? set.width ?? 16
			const height = icon.height ?? set.height ?? 16
			return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${width} ${height}">${icon.body}</svg>`
		}
	}
	throw new Error(`No picture called ${name}`)
}

const names = Object.keys({ ...PICTURE_WORDS, ...DISH_WORDS })
const rows = Math.ceil(names.length / COLUMNS)
const inner = SIZE - 2 * MARGIN
const pictures = await Promise.all(names.map(async (name, index) => ({
	input: await sharp(Buffer.from(await toSvg(name)), { density: 144 }).resize(inner, inner, { fit: 'contain', background: '#0000' }).png().toBuffer(),
	left: (index % COLUMNS) * SIZE + MARGIN,
	top: Math.floor(index / COLUMNS) * SIZE + MARGIN,
})))
const sheet = await sharp({ create: { width: COLUMNS * SIZE, height: rows * SIZE, channels: 4, background: '#0000' } })
	.composite(pictures).webp({ quality: 72, alphaQuality: 80, effort: 6 }).toBuffer()

await writeFile('img/pictures.webp', sheet)
await writeFile('src/pictures.json', JSON.stringify({ hash: createHash('sha256').update(sheet).digest('hex').slice(0, 8), columns: COLUMNS, rows, names }, null, '\t') + '\n')
process.stdout.write(`${names.length} pictures, ${Math.round(sheet.length / 1024)} KB\n`)
