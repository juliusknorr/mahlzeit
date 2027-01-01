<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * Plain query builder instead of entities: the sync reads "everything newer than a revision"
 * from tables with a composite key, which neither QBMapper nor the ORM of Nextcloud 35 support.
 *
 * @psalm-type Table = 'mahlzeit_items'|'mahlzeit_categories'
 */
class HouseholdRepository {
	/** @var list<Table> */
	private const array TABLES = ['mahlzeit_items', 'mahlzeit_categories'];

	public function __construct(
		private IDBConnection $db,
	) {
	}

	public function findHousehold(string $userId): ?int {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('household_id')
			->from('mahlzeit_members')
			->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId)))
			->executeQuery();
		$id = $result->fetchOne();
		$result->closeCursor();
		return $id === false ? null : (int)$id;
	}

	public function createHousehold(string $userId): int {
		$qb = $this->db->getQueryBuilder();
		$qb->insert('mahlzeit_households')
			->values(['revision' => $qb->createNamedParameter(1, IQueryBuilder::PARAM_INT)])
			->executeStatement();
		$household = $qb->getLastInsertId();

		$qb = $this->db->getQueryBuilder();
		$qb->insert('mahlzeit_members')
			->values([
				'user_id' => $qb->createNamedParameter($userId),
				'household_id' => $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT),
			])
			->executeStatement();
		return $household;
	}

	public function getRevision(int $household): int {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('revision')
			->from('mahlzeit_households')
			->where($qb->expr()->eq('id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->executeQuery();
		$revision = (int)$result->fetchOne();
		$result->closeCursor();
		return $revision;
	}

	/**
	 * Starts a write. The update locks the household row until the transaction ends, so writes of
	 * one household happen one after the other and no device can skip a revision.
	 */
	public function nextRevision(int $household): int {
		$qb = $this->db->getQueryBuilder();
		$qb->update('mahlzeit_households')
			->set('revision', $qb->func()->add('revision', $qb->createNamedParameter(1, IQueryBuilder::PARAM_INT)))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->executeStatement();
		return $this->getRevision($household);
	}

	/**
	 * @param Table $table
	 * @return list<array<string, mixed>>
	 */
	public function findNewer(string $table, int $household, int $since): array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('*')
			->from($table)
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->gt('revision', $qb->createNamedParameter($since, IQueryBuilder::PARAM_INT)))
			->executeQuery();
		$rows = $result->fetchAll();
		$result->closeCursor();
		return $rows;
	}

	/** @param Table $table */
	public function exists(string $table, int $household, string $id): bool {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('id')
			->from($table)
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('id', $qb->createNamedParameter($id)))
			->executeQuery();
		$found = $result->fetchOne() !== false;
		$result->closeCursor();
		return $found;
	}

	/**
	 * @param Table $table
	 * @param array<string, string|int|float|bool|null> $values column => value
	 */
	public function insert(string $table, int $household, string $id, array $values): void {
		$qb = $this->db->getQueryBuilder();
		$parameters = [
			'household_id' => $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT),
			'id' => $qb->createNamedParameter($id),
		];
		foreach ($values as $column => $value) {
			$parameters[$column] = $qb->createNamedParameter($value, $this->type($value));
		}
		$qb->insert($table)->values($parameters)->executeStatement();
	}

	/**
	 * @param Table $table
	 * @param array<string, string|int|float|bool|null> $values column => value
	 */
	public function update(string $table, int $household, string $id, array $values): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update($table)
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('id', $qb->createNamedParameter($id)));
		foreach ($values as $column => $value) {
			$qb->set($column, $qb->createNamedParameter($value, $this->type($value)));
		}
		$qb->executeStatement();
	}

	/** Removes an account, and the household with it when nobody is left. */
	public function removeMember(string $userId): void {
		$household = $this->findHousehold($userId);
		if ($household === null) {
			return;
		}
		$this->nextRevision($household);

		$qb = $this->db->getQueryBuilder();
		$qb->delete('mahlzeit_members')
			->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId)))
			->executeStatement();

		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('user_id')
			->from('mahlzeit_members')
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->setMaxResults(1)
			->executeQuery();
		$left = $result->fetchOne() !== false;
		$result->closeCursor();
		if ($left) {
			return;
		}

		foreach (self::TABLES as $table) {
			$qb = $this->db->getQueryBuilder();
			$qb->delete($table)
				->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
				->executeStatement();
		}
		$qb = $this->db->getQueryBuilder();
		$qb->delete('mahlzeit_households')
			->where($qb->expr()->eq('id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->executeStatement();
	}

	/** @return IQueryBuilder::PARAM_* */
	private function type(string|int|float|bool|null $value): int|string {
		return match (true) {
			is_int($value) => IQueryBuilder::PARAM_INT,
			is_bool($value) => IQueryBuilder::PARAM_BOOL,
			default => IQueryBuilder::PARAM_STR,
		};
	}
}
