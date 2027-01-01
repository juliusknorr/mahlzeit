<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<span class="picture" :style="style" aria-hidden="true">
		<NcIconSvgWrapper
			v-if="!style"
			:path="categoryIcon(categoryId)"
			:size="24"
			class="picture__icon" />
	</span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import { categoryIcon } from './icons.ts'
import { findPicture, pictureStyle } from './pictures.ts'

const props = defineProps<{
	name: string
	categoryId: string
	/** Chosen by hand */
	chosen?: string
}>()

const style = computed(() => pictureStyle(props.chosen ?? findPicture(props.name) ?? ''))
</script>

<style scoped>
.picture {
	display: inline-flex;
	flex: none;
	align-items: center;
	justify-content: center;
	width: var(--picture-size, 44px);
	height: var(--picture-size, 44px);
	color: var(--color-text-maxcontrast);
}

/* Grows with the picture */
.picture__icon :deep(svg) {
	width: calc(var(--picture-size, 44px) * .6);
	height: calc(var(--picture-size, 44px) * .6);
}
</style>
