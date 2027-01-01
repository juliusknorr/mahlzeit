<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

use OCA\Mahlzeit\Db\HouseholdRepository;
use OCP\AppFramework\Db\TTransactional;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\DB\Exception;
use OCP\IDBConnection;
use OCP\IL10N;

/**
 * Devices send field values ("done = yes"), never steps ("add 1"), so a repeated request does no harm.
 * Changes that make no sense are skipped instead of refused: a device must never get stuck on one of them.
 *
 * @psalm-type MahlzeitItem = array{id: string, name: string, amount: string, categoryId: string, done: bool, createdAt: int, deleted: bool}
 * @psalm-type MahlzeitCategory = array{id: string, name: string, position: float, deleted: bool}
 * @psalm-type MahlzeitSync = array{household: string, revision: int, reset: bool, items: list<MahlzeitItem>, categories: list<MahlzeitCategory>}
 */
class SyncService {
	use TTransactional;

	private const array TABLES = ['item' => 'mahlzeit_items', 'category' => 'mahlzeit_categories'];

	public function __construct(
		private HouseholdRepository $repository,
		private IDBConnection $db,
		private ITimeFactory $time,
		private IL10N $l,
		private PushService $push,
	) {
	}

	/**
	 * @param ?string $household the household the device knows, null on a new device
	 * @param int $since the last revision the device has seen
	 * @param array<array-key, mixed> $changes
	 * @return MahlzeitSync
	 */
	public function sync(string $userId, ?string $household, int $since, array $changes): array {
		$id = $this->getHousehold($userId);
		if ($household !== null && $household !== (string)$id) {
			// The device does not know yet that this account has joined or left a household. Items keep
			// their ids when somebody joins, so they still fit. Categories belong to the household.
			$since = 0;
			$changes = array_filter($changes, static fn (mixed $change): bool => is_array($change) && ($change['type'] ?? null) === 'item');
		}
		if ($changes !== []) {
			$this->atomicRetry(function () use ($id, $changes): void {
				$revision = $this->repository->nextRevision($id);
				foreach ($changes as $change) {
					$this->apply($id, $revision, $change);
				}
			}, $this->db);
			$this->push->householdChanged($id);
		}

		// Read the revision first: a change saved in between is then sent twice, never missed
		$revision = $this->repository->getRevision($id);
		if ($since < 0 || $since > $revision) {
			$since = 0;
		}
		return [
			'household' => (string)$id,
			'revision' => $revision,
			'reset' => $since === 0,
			'items' => array_map($this->formatItem(...), $this->repository->findNewer('mahlzeit_items', $id, $since)),
			'categories' => array_map($this->formatCategory(...), $this->repository->findNewer('mahlzeit_categories', $id, $since)),
		];
	}

	/** The household of an account, a new one with the starter categories if it has none */
	public function getHousehold(string $userId): int {
		return $this->repository->findHousehold($userId) ?? $this->createHousehold($userId);
	}

	/** Items keep their ids: changes still waiting on a device of the joining account fit afterwards */
	public function copyOpenItems(int $from, int $to, int $revision): void {
		$key = static fn (string $name): string => mb_strtolower($name);
		$names = array_column($this->repository->findNewer('mahlzeit_categories', $from, 0), 'name', 'id');
		$target = array_filter($this->repository->findNewer('mahlzeit_categories', $to, 0), static fn (array $row): bool => $row['deleted_at'] === null);
		$ids = array_column($target, 'id', 'id');
		$idsByName = array_combine(array_map($key, array_column($target, 'name')), array_column($target, 'id'));

		foreach ($this->repository->findNewer('mahlzeit_items', $from, 0) as $item) {
			if ($item['deleted_at'] !== null || (bool)$item['done'] || $this->repository->exists('mahlzeit_items', $to, (string)$item['id'])) {
				continue;
			}
			$category = (string)$item['category_id'];
			$this->repository->insert('mahlzeit_items', $to, (string)$item['id'], [
				'name' => (string)$item['name'],
				'amount' => (string)$item['amount'],
				'category_id' => (string)($ids[$category] ?? $idsByName[$key((string)($names[$category] ?? ''))] ?? ''),
				'done' => false,
				'created_at' => (int)$item['created_at'],
				'revision' => $revision,
			]);
		}
	}

	private function createHousehold(string $userId): int {
		try {
			return $this->atomic(function () use ($userId): int {
				$household = $this->repository->createHousehold($userId);
				$position = 1;
				foreach ($this->starterCategories() as $id => $name) {
					$this->repository->insert('mahlzeit_categories', $household, $id, [
						'name' => $name,
						'position' => (float)$position++,
						'revision' => 1,
					]);
				}
				return $household;
			}, $this->db);
		} catch (Exception $e) {
			// Another device of the same account was faster
			$household = $e->getReason() === Exception::REASON_UNIQUE_CONSTRAINT_VIOLATION
				? $this->repository->findHousehold($userId)
				: null;
			return $household ?? throw $e;
		}
	}

	/**
	 * The ids are also used in src/categories.ts to guess the category of a new item.
	 *
	 * @return array<string, string>
	 */
	private function starterCategories(): array {
		return [
			'produce' => $this->l->t('Fruit and vegetables'),
			'bread' => $this->l->t('Bread and bakery'),
			'meat' => $this->l->t('Meat and fish'),
			'dairy' => $this->l->t('Dairy and eggs'),
			'pantry' => $this->l->t('Tins and dry goods'),
			'frozen' => $this->l->t('Frozen food'),
			'drinks' => $this->l->t('Drinks'),
			'household' => $this->l->t('Household and care'),
		];
	}

	private function apply(int $household, int $revision, mixed $change): void {
		if (!is_array($change)
			|| !is_string($change['type'] ?? null) || !isset(self::TABLES[$change['type']])
			|| !is_string($change['id'] ?? null) || preg_match('/^[A-Za-z0-9-]{1,36}$/D', $change['id']) !== 1
			|| !is_array($change['fields'] ?? null)) {
			return;
		}
		$table = self::TABLES[$change['type']];
		$fields = $change['fields'];
		$values = $table === 'mahlzeit_items' ? $this->itemValues($fields) : $this->categoryValues($fields);
		if (is_bool($fields['deleted'] ?? null)) {
			$values['deleted_at'] = $fields['deleted'] ? $this->time->getTime() : null;
		}
		if ($values === []) {
			return;
		}
		$values['revision'] = $revision;

		if ($this->repository->exists($table, $household, $change['id'])) {
			$this->repository->update($table, $household, $change['id'], $values);
		} elseif (isset($values['name'])) {
			if ($table === 'mahlzeit_items') {
				$createdAt = $fields['createdAt'] ?? null;
				$values['created_at'] = is_int($createdAt) && $createdAt > 0 ? $createdAt : $this->time->getTime() * 1000;
			}
			$this->repository->insert($table, $household, $change['id'], $values);
		}
	}

	/** @return array<string, string|bool|float|int|null> */
	private function itemValues(array $fields): array {
		$values = $this->name($fields, 255);
		if (is_string($fields['amount'] ?? null)) {
			$values['amount'] = mb_substr(trim($fields['amount']), 0, 64);
		}
		if (is_string($fields['categoryId'] ?? null)) {
			$values['category_id'] = mb_substr($fields['categoryId'], 0, 36);
		}
		if (is_bool($fields['done'] ?? null)) {
			$values['done'] = $fields['done'];
		}
		return $values;
	}

	/** @return array<string, string|bool|float|int|null> */
	private function categoryValues(array $fields): array {
		$values = $this->name($fields, 64);
		$position = $fields['position'] ?? null;
		if (is_int($position) || is_float($position)) {
			$values['position'] = (float)$position;
		}
		return $values;
	}

	/** @return array<string, string> */
	private function name(array $fields, int $length): array {
		$name = is_string($fields['name'] ?? null) ? trim($fields['name']) : '';
		return $name === '' ? [] : ['name' => mb_substr($name, 0, $length)];
	}

	/** @return MahlzeitItem */
	private function formatItem(array $row): array {
		return [
			'id' => (string)$row['id'],
			'name' => (string)$row['name'],
			'amount' => (string)$row['amount'],
			'categoryId' => (string)$row['category_id'],
			'done' => (bool)$row['done'],
			'createdAt' => (int)$row['created_at'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitCategory */
	private function formatCategory(array $row): array {
		return [
			'id' => (string)$row['id'],
			'name' => (string)$row['name'],
			'position' => (float)$row['position'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}
}
