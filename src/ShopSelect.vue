<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<div class="shop">
		<label :for="id">{{ t('mahlzeit', 'Shop') }}</label>
		<!-- The browser's own select opens the large picker on phones -->
		<select :id="id" ref="select" v-model="chosen">
			<option v-for="shop in shops.list.value" :key="shop.id" :value="shop.id">
				{{ shop.name }}
			</option>
		</select>
	</div>
</template>

<script setup lang="ts">
import type { Shops } from './shops.ts'

import { t } from '@nextcloud/l10n'
import { computed, useId, useTemplateRef } from 'vue'

const props = defineProps<{ shops: Shops }>()

const chosen = computed({
	get: () => props.shops.current.value?.id,
	set: (id) => props.shops.choose(id!),
})

/** The list and the sidebar both have one */
const id = useId()
const select = useTemplateRef('select')
defineExpose({ focus: () => select.value?.focus() })
</script>

<style scoped>
.shop {
	display: flex;
	align-items: center;
	gap: 8px;
}

select {
	flex: 1;
	min-width: 0;
	margin: 0;
	text-overflow: ellipsis;
}
</style>
