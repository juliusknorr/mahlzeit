<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div v-if="pantry.counting.value" class="stock">
		<!-- No components here, there can be hundreds -->
		<button
			type="button"
			:disabled="value === 0"
			:aria-label="t('mahlzeit', 'One {name} less in {place}', names, { escape: false })"
			@click="pantry.set(product, place.id, value - 1)">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path :d="mdiMinus" /></svg>
		</button>
		<span class="stock__count">{{ value }}</span>
		<button
			type="button"
			:disabled="value >= MAX_PACKS"
			:aria-label="t('mahlzeit', 'One {name} more in {place}', names, { escape: false })"
			@click="pantry.set(product, place.id, value + 1)">
			<svg viewBox="0 0 24 24" aria-hidden="true"><path :d="mdiPlus" /></svg>
		</button>
	</div>
	<select
		v-else
		class="stock__level"
		:class="`stock__level--${value}`"
		:aria-label="t('mahlzeit', '{name} in {place}', names, { escape: false })"
		:value="value"
		@change="pantry.set(product, place.id, Number(($event.target as HTMLSelectElement).value))">
		<option v-for="level in [2, 1, 0]" :key="level" :value="level">
			{{ levelName(level) }}
		</option>
	</select>
</template>

<script setup lang="ts">
import type { Pantry } from './pantry.ts'
import type { Place, Product } from './types.ts'

import { mdiMinus, mdiPlus } from '@mdi/js'
import { t } from '@nextcloud/l10n'
import { computed } from 'vue'
import { levelName, MAX_PACKS } from './pantry.ts'

const props = defineProps<{ pantry: Pantry, product: Product, place: Place }>()

const value = computed(() => props.pantry.amount(props.product.id, props.place.id))
const names = computed(() => ({ name: props.product.name, place: props.place.name }))
</script>

<style scoped>
.stock {
	display: flex;
	flex: none;
	align-items: center;
}

.stock button {
	display: flex;
	align-items: center;
	justify-content: center;
	width: 44px;
	height: 44px;
	margin: 0;
	padding: 0;
	border: 0;
	background: transparent;
	box-shadow: none;
}

.stock button:hover:not(:disabled) {
	background: var(--color-background-hover);
}

.stock svg {
	width: 20px;
	height: 20px;
	fill: currentColor;
}

.stock__count {
	min-width: 28px;
	font-weight: bold;
	font-variant-numeric: tabular-nums;
	text-align: center;
}

.stock__level {
	flex: none;
	width: auto;
	min-height: 44px;
	margin: 0;
}

.stock__level--1 {
	border-color: var(--color-border-warning, var(--color-warning));
}

.stock__level--0 {
	color: var(--color-text-maxcontrast);
}
</style>
