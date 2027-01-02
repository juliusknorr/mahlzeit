/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { generateUrl } from '@nextcloud/router'
import { toWebAddress } from './recipe.ts'

/** What another app has shared, for a new dish. One of the two can be empty. */
export interface Share {
	title: string
	url: string
}

const LINKS = /https?:\/\/[^\s<>"]*/gi
const MAX_TITLE = 100

/** Without the punctuation of the sentence around it. A closing bracket stays if it belongs to the address. */
function trimLink(link: string): string {
	let trimmed = link
	while (/[.,;:!?'”“’»…\]}]$/.test(trimmed) || (trimmed.endsWith(')') && trimmed.split(')').length > trimmed.split('(').length)) {
		trimmed = trimmed.slice(0, -1)
	}
	return trimmed
}

function toTitle(text: string): string {
	const title = text.replace(LINKS, ' ').replace(/\s+/g, ' ').trim()
	const letters = [...title]
	if (letters.length <= MAX_TITLE) {
		return title
	}
	return letters.slice(0, MAX_TITLE).join('').replace(/\s\S*$/, '') + '…'
}

/**
 * Finds link and title. Android puts the link into the text, often with other words around it.
 *
 * @param search query of the address, the names are in lib/Controller/PageController.php
 */
export function readShare(search: string): Share | undefined {
	const params = new URLSearchParams(search)
	const [title, text, link] = ['title', 'text', 'url'].map((name) => params.get(name) ?? '') as [string, string, string]
	const url = [link, text, title]
		.flatMap((value) => value.match(LINKS) ?? [])
		.map((match) => toWebAddress(trimLink(match)))
		.find((address) => address !== '') ?? ''
	// The words around a link are rarely the name of the dish
	const share = { url, title: toTitle(title) || (url === '' ? toTitle(text) : '') }
	return share.url || share.title ? share : undefined
}

/**
 * Replaces the query of the address, so a reload or coming back does not open the shared dish again
 *
 * @param search new query, empty for none
 */
export function setSearch(search: string) {
	history.replaceState(history.state, '', location.pathname + search + location.hash)
}

/** Only an installed app is offered for sharing. In a tab a link of some other page has led here. */
export function isInstalled(): boolean {
	return !matchMedia('(display-mode: browser)').matches
}

/**
 * Nextcloud links the manifest of its theming app, which cannot be extended. Ours is the same plus sharing.
 * A custom theme with its own manifest keeps it.
 */
export function linkManifest() {
	const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"][href*="/apps/theming/"]')
	if (link) {
		link.href = generateUrl('/apps/mahlzeit/manifest') + new URL(link.href).search
	}
}
