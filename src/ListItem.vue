<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<li class="item" :class="{ 'item--tile': tile, 'item--done': item.done }">
		<button
			type="button"
			role="checkbox"
			class="item__check"
			:aria-checked="item.done"
			@click="emit('tick')">
			<svg
				v-if="!tile"
				class="item__box"
				viewBox="0 0 24 24"
				aria-hidden="true">
				<path :d="item.done ? mdiCheckboxMarked : mdiCheckboxBlankOutline" />
			</svg>
			<ItemPicture :name="item.name" :categoryId="item.categoryId" :chosen="chosen" />
			<span class="item__text">
				<span class="item__name">{{ item.name }}</span> <span v-if="item.amount" class="item__more">{{ item.amount }}</span>
				<span v-if="dish && !item.done" class="item__more item__dish">{{ dish }}</span>
				<span v-if="stock && !item.done" class="item__more item__stock">{{ stock }}</span>
			</span>
		</button>
		<NcButton
			v-if="!item.done"
			class="item__edit"
			variant="tertiary"
			:aria-label="t('mahlzeit', 'Edit {name}', { name: item.name }, { escape: false })"
			@click="emit('edit')">
			<template #icon>
				<NcIconSvgWrapper :path="mdiPencilOutline" :size="tile ? 16 : 20" />
			</template>
		</NcButton>
	</li>
</template>

<script setup lang="ts">
import type { Item } from './types.ts'

import { mdiCheckboxBlankOutline, mdiCheckboxMarked, mdiPencilOutline } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import ItemPicture from './ItemPicture.vue'

defineProps<{
	item: Item
	/** Picture chosen for this name */
	chosen?: string
	dish?: string
	/** What is still at home */
	stock?: string
	tile: boolean
}>()
const emit = defineEmits<{ tick: [], edit: [] }>()
</script>

<style scoped>
.item {
	position: relative;
	display: flex;
	align-items: center;
}

/* Nextcloud styles every button, this one is the whole row */
.item__check {
	display: flex;
	flex: 1;
	align-items: center;
	gap: 8px;
	min-width: 0;
	min-height: 56px;
	margin: 0;
	padding: 4px 4px 4px 0;
	border: 0;
	border-radius: var(--border-radius-element);
	background: transparent;
	box-shadow: none;
	color: inherit;
	font-weight: normal;
	text-align: start;
}

.item__check:hover {
	background: var(--color-background-hover);
}

.item__check:focus-visible {
	outline: 2px solid var(--color-main-text);
	outline-offset: -2px;
}

.item__box {
	flex: none;
	width: 24px;
	height: 24px;
	margin: 0 6px;
	fill: var(--color-primary-element);
}

.item__text {
	min-width: 0;
	overflow-wrap: anywhere;
}

.item__name {
	display: block;
	font-weight: 600;
}

.item__more {
	color: var(--color-text-maxcontrast);
}

.item__dish {
	font-size: var(--font-size-small, 13px);
}

.item__stock {
	display: block;
	font-size: var(--font-size-small, 13px);
}

.item__more + .item__dish::before {
	content: '· ';
}

.item--done .item__check {
	--picture-size: 32px;
	min-height: 44px;
	opacity: .7;
}

.item--done .item__name {
	font-weight: normal;
	text-decoration: line-through;
}

.item--tile {
	--picture-size: 64px;
	align-items: stretch;
}

.item--tile .item__check {
	flex-direction: column;
	gap: 4px;
	padding: 10px 6px 8px;
	border-radius: var(--border-radius-container);
	background: var(--color-background-dark);
	text-align: center;
}

.item--tile .item__check:hover {
	background: var(--color-background-darker);
}

.item--tile .item__text {
	width: 100%;
	font-size: var(--font-size-small, 13px);
	line-height: 1.3;
	hyphens: auto;
}

.item--tile .item__more {
	display: block;
}

.item--tile .item__more + .item__dish::before {
	content: none;
}

.item--tile .item__edit {
	position: absolute;
	inset-block-start: 0;
	inset-inline-end: 0;
}
</style>
