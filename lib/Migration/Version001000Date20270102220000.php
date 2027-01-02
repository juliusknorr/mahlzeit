<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Migration;

use Closure;
use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\AppFramework\Db\TTransactional;
use OCP\IDBConnection;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** Starts the collection of every household with the dishes it has planned so far */
class Version001000Date20270102220000 extends SimpleMigrationStep {
	use TTransactional;

	public function __construct(
		private HouseholdRepository $repository,
		private IDBConnection $db,
	) {
	}

	public function postSchemaChange(IOutput $output, Closure $schemaClosure, array $options): void {
		foreach ($this->repository->findHouseholds() as $household) {
			$this->atomic(function () use ($household): void {
				$this->collect($household);
			}, $this->db);
		}
	}

	private function collect(int $household): void {
		$latest = [];
		foreach ($this->repository->findNewer('mahlzeit_dishes', $household, 0) as $dish) {
			if ((string)$dish['title'] === '' || (string)$dish['leftovers_of'] !== '') {
				continue;
			}
			$key = mb_strtolower((string)$dish['title']);
			// Planned twice on one day: the one that was not removed
			$rank = [(string)$dish['day'], $dish['deleted_at'] === null];
			if (!isset($latest[$key]) || $rank > $latest[$key]['rank']) {
				$latest[$key] = ['rank' => $rank, 'dish' => $dish];
			}
		}
		if ($latest === []) {
			return;
		}
		// Devices only ask for what is newer than the last revision they know
		$revision = $this->repository->nextRevision($household);
		foreach ($latest as $key => ['dish' => $dish]) {
			$id = substr(hash('sha256', 'dish ' . $key), 0, 32);
			// Stopped halfway and started again
			if ($this->repository->exists('mahlzeit_dishes', $household, $id)) {
				continue;
			}
			$this->repository->insert('mahlzeit_dishes', $household, $id, [
				'day' => '',
				'title' => (string)$dish['title'],
				'ingredients' => (string)$dish['ingredients'],
				'servings' => (int)$dish['servings'],
				'scaling' => (string)$dish['scaling'],
				'url' => (string)$dish['url'],
				'revision' => $revision,
			]);
		}
	}
}
