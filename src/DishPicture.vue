<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<span
		v-if="style"
		class="picture"
		:style="style"
		aria-hidden="true" />
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { findDishPicture, pictureStyle } from './pictures.ts'

/** Without a picture that fits there is none, every dish with the same plate would say nothing */
const props = defineProps<{ title: string }>()
const style = computed(() => pictureStyle(findDishPicture(props.title) ?? ''))
</script>

<style scoped>
.picture {
	flex: none;
	width: var(--picture-size, 28px);
	height: var(--picture-size, 28px);
}
</style>
