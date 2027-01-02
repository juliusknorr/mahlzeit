<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcNoteCard type="info">
		<p>{{ t('mahlzeit', '{name} invites you to plan and shop together.', { name: invitation.from.displayName }, { escape: false }) }}</p>
		<p>{{ shared ? t('mahlzeit', 'The current list stays with the others.') : t('mahlzeit', 'Open items, the week plan and the pantry come along.') }}</p>
		<p v-if="household.failed.value" role="alert">
			{{ t('mahlzeit', 'That did not work. Sharing needs a connection to the server.') }}
		</p>
		<div class="buttons">
			<NcButton variant="primary" :disabled="household.busy.value" @click="household.accept(invitation.id)">
				{{ t('mahlzeit', 'Accept') }}
			</NcButton>
			<NcButton :disabled="household.busy.value" @click="household.decline(invitation.id)">
				{{ t('mahlzeit', 'Decline') }}
			</NcButton>
		</div>
	</NcNoteCard>
</template>

<script setup lang="ts">
import type { Household, HouseholdStore } from './household.ts'

import { t } from '@nextcloud/l10n'
import { computed } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'

const props = defineProps<{ household: HouseholdStore, invitation: Household['invitations'][number] }>()

const shared = computed(() => props.household.state.value.members.length > 1)
</script>

<style scoped>
.buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 8px;
}
</style>
