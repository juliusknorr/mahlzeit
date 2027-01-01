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
 * @psalm-type Table = 'mahlzeit_items'|'mahlzeit_categories'|'mahlzeit_dishes'
 * @psalm-type Invitation = array{id: int, household: int, userId: string, invitedBy: string}
 */
class HouseholdRepository {
	/** @var list<Table> */
	private const array TABLES = ['mahlzeit_items', 'mahlzeit_categories', 'mahlzeit_dishes'];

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
		$this->addMember($userId, $household);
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
		$found = $qb->update('mahlzeit_households')
			->set('revision', $qb->func()->add('revision', $qb->createNamedParameter(1, IQueryBuilder::PARAM_INT)))
			->where($qb->expr()->eq('id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->executeStatement() > 0;
		if (!$found) {
			// The account has moved to another household since the request has started
			throw new \RuntimeException('Household is gone');
		}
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
		return $this->find($table, $household, $id) !== null;
	}

	/**
	 * @param Table $table
	 * @return ?array<string, mixed>
	 */
	public function find(string $table, int $household, string $id): ?array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('*')
			->from($table)
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('id', $qb->createNamedParameter($id)))
			->executeQuery();
		$row = $result->fetch();
		$result->closeCursor();
		return $row === false ? null : $row;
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

	public function removeLeftovers(int $household, string $dishId, int $deletedAt, int $revision): void {
		$qb = $this->db->getQueryBuilder();
		$qb->update('mahlzeit_dishes')
			->set('deleted_at', $qb->createNamedParameter($deletedAt, IQueryBuilder::PARAM_INT))
			->set('revision', $qb->createNamedParameter($revision, IQueryBuilder::PARAM_INT))
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->eq('leftovers_of', $qb->createNamedParameter($dishId)))
			->andWhere($qb->expr()->isNull('deleted_at'))
			->executeStatement();
	}

	/** @return list<string> account ids */
	public function findMembers(int $household): array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('user_id')
			->from('mahlzeit_members')
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->orderBy('user_id')
			->executeQuery();
		$members = array_map(strval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
		$result->closeCursor();
		return $members;
	}

	public function addMember(string $userId, int $household): void {
		$qb = $this->db->getQueryBuilder();
		$qb->insert('mahlzeit_members')
			->values([
				'user_id' => $qb->createNamedParameter($userId),
				'household_id' => $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT),
			])
			->executeStatement();
	}

	/** Takes an account out of its household, and removes the household with everything in it when nobody is left. */
	public function removeMember(string $userId, int $household): void {
		$this->nextRevision($household);
		$this->delete('mahlzeit_members', 'user_id', $userId);
		if ($this->findMembers($household) !== []) {
			return;
		}
		foreach ([...self::TABLES, 'mahlzeit_invitations'] as $table) {
			$this->delete($table, 'household_id', $household);
		}
		$this->delete('mahlzeit_households', 'id', $household);
	}

	/**
	 * @param 'id'|'household_id'|'user_id'|'invited_by' $column
	 * @return list<Invitation>
	 */
	public function findInvitations(string $column, string|int $value): array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('*')
			->from('mahlzeit_invitations')
			->where($qb->expr()->eq($column, $qb->createNamedParameter($value, $this->type($value))))
			->orderBy('id')
			->executeQuery();
		$invitations = array_map(static fn (array $row): array => [
			'id' => (int)$row['id'],
			'household' => (int)$row['household_id'],
			'userId' => (string)$row['user_id'],
			'invitedBy' => (string)$row['invited_by'],
		], $result->fetchAll());
		$result->closeCursor();
		return $invitations;
	}

	public function addInvitation(int $household, string $userId, string $invitedBy): int {
		$qb = $this->db->getQueryBuilder();
		$qb->insert('mahlzeit_invitations')
			->values([
				'household_id' => $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT),
				'user_id' => $qb->createNamedParameter($userId),
				'invited_by' => $qb->createNamedParameter($invitedBy),
			])
			->executeStatement();
		return $qb->getLastInsertId();
	}

	public function removeInvitation(int $id): void {
		$this->delete('mahlzeit_invitations', 'id', $id);
	}

	private function delete(string $table, string $column, string|int $value): void {
		$qb = $this->db->getQueryBuilder();
		$qb->delete($table)
			->where($qb->expr()->eq($column, $qb->createNamedParameter($value, $this->type($value))))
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
