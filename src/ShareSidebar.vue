<!--
  - SPDX-FileCopyrightText: 2027 Julius Knorr
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
<template>
	<NcAppSidebar :name="t('mahlzeit', 'Household')" @close="emit('close')">
		<div class="share">
			<p>{{ t('mahlzeit', 'Everybody here sees the same week plan and list and can change everything.') }}</p>

			<NcSelectUsers
				v-model="selected"
				:inputLabel="t('mahlzeit', 'Invite an account')"
				:placeholder="t('mahlzeit', 'Search for a name')"
				:options="options"
				:loading="searching"
				:disabled="household.busy.value"
				@search="search"
				@update:modelValue="invite" />
			<p v-if="household.failed.value" class="error" role="alert">
				{{ t('mahlzeit', 'That did not work. Sharing needs a connection to the server.') }}
			</p>

			<ul :aria-label="t('mahlzeit', 'Members')">
				<li v-for="{ id, displayName } in members" :key="id">
					<NcAvatar
						:user="id"
						:displayName="displayName"
						hideStatus
						disableMenu />
					<span class="name">{{ displayName }}</span>
				</li>
				<li v-for="{ id, displayName } in household.state.value.invited" :key="id">
					<NcAvatar
						:user="id"
						:displayName="displayName"
						hideStatus
						disableMenu />
					<span class="name">{{ displayName }}<small>{{ t('mahlzeit', 'Invited') }}</small></span>
					<NcButton
						variant="tertiary"
						:disabled="household.busy.value"
						:aria-label="t('mahlzeit', 'Take back the invitation for {name}', { name: displayName }, { escape: false })"
						@click="household.revoke(id)">
						<template #icon>
							<NcIconSvgWrapper :path="mdiClose" />
						</template>
					</NcButton>
				</li>
			</ul>

			<template v-if="members.length > 1">
				<NcButton v-if="!leaving" wide @click="leaving = true">
					{{ t('mahlzeit', 'Stop sharing') }}
				</NcButton>
				<NcNoteCard v-else type="warning">
					<p>{{ t('mahlzeit', 'The list stays with the others, a new empty list starts here.') }}</p>
					<div class="buttons">
						<NcButton @click="leaving = false">
							{{ t('mahlzeit', 'Cancel') }}
						</NcButton>
						<NcButton variant="error" :disabled="household.busy.value" @click="leave">
							{{ t('mahlzeit', 'Leave the list') }}
						</NcButton>
					</div>
				</NcNoteCard>
			</template>

			<div>
				<NcCheckboxRadioSwitch type="switch" :modelValue="pantry.on.value" @update:modelValue="pantry.turn($event === true)">
					{{ t('mahlzeit', 'Keep a pantry') }}
				</NcCheckboxRadioSwitch>
				<p class="hint">
					{{ t('mahlzeit', 'Shows what is at home and where, with a barcode scanner. Switched off, everything in it is kept.') }}
				</p>
			</div>
		</div>
	</NcAppSidebar>
</template>

<script setup lang="ts">
import type { OCSResponse } from '@nextcloud/typings/ocs'
import type { NcSelectUsersModel } from '@nextcloud/vue/components/NcSelectUsers'
import type { HouseholdStore } from './household.ts'
import type { Pantry } from './pantry.ts'

import { mdiClose } from '@mdi/js'
import axios from '@nextcloud/axios'
import { t } from '@nextcloud/l10n'
import { generateOcsUrl } from '@nextcloud/router'
import { computed, ref } from 'vue'
import NcAppSidebar from '@nextcloud/vue/components/NcAppSidebar'
import NcAvatar from '@nextcloud/vue/components/NcAvatar'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import NcSelectUsers from '@nextcloud/vue/components/NcSelectUsers'

const props = defineProps<{ household: HouseholdStore, pantry: Pantry }>()
const emit = defineEmits<{ close: [] }>()

const members = computed(() => props.household.state.value.members)
const selected = ref<NcSelectUsersModel>()
const options = ref<NcSelectUsersModel[]>([])
const searching = ref(false)
const leaving = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined
let latest = ''

props.household.load()

/** The account search of Nextcloud, it follows the sharing settings of the server */
function search(text: string) {
	clearTimeout(timer)
	latest = text.trim()
	if (latest === '') {
		options.value = []
		return
	}
	timer = setTimeout(async () => {
		const query = latest
		searching.value = true
		try {
			const { data } = await axios.get<OCSResponse<{ id: string, label: string, subline: string }[]>>(generateOcsUrl('core/autocomplete/get'), {
				params: { search: query, itemType: 'mahlzeit', shareTypes: [0], limit: 10 },
				headers: { 'OCS-APIRequest': 'true' },
			})
			const { members, invited } = props.household.state.value
			const known = new Set([...members, ...invited].map(({ id }) => id))
			if (query === latest) {
				options.value = data.ocs.data.filter(({ id }) => !known.has(id)).map(({ id, label, subline }) => ({ id, user: id, displayName: label, subname: subline }))
			}
		} catch {
			options.value = []
		} finally {
			searching.value = false
		}
	}, 300)
}

async function invite() {
	if (selected.value) {
		await props.household.invite(selected.value.id)
		selected.value = undefined
		options.value = []
	}
}

async function leave() {
	if (await props.household.leave()) {
		leaving.value = false
	}
}
</script>

<style scoped>
.share {
	display: grid;
	gap: 16px;
	padding: 4px 16px 16px;
}

li {
	display: flex;
	align-items: center;
	gap: 12px;
	min-height: 52px;
}

.name {
	flex: 1;
	min-width: 0;
	overflow-wrap: anywhere;
}

small,
.hint {
	display: block;
	color: var(--color-text-maxcontrast);
}

.error {
	color: var(--color-text-error);
}

.buttons {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 8px;
}
</style>
