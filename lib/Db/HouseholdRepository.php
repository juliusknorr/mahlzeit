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
 * @psalm-type Table = 'mahlzeit_items'|'mahlzeit_categories'|'mahlzeit_dishes'|'mahlzeit_shops'|'mahlzeit_places'|'mahlzeit_products'|'mahlzeit_barcodes'|'mahlzeit_stock'|'mahlzeit_settings'
 * @psalm-type Invitation = array{id: int, household: int, userId: string, invitedBy: string}
 * @psalm-type PlannedDish = array{id: string, day: string, title: string, ingredients: string, url: string, original: ?string}
 */
class HouseholdRepository {
	/** @var list<Table> */
	private const array TABLES = ['mahlzeit_items', 'mahlzeit_categories', 'mahlzeit_dishes', 'mahlzeit_shops', 'mahlzeit_places', 'mahlzeit_products', 'mahlzeit_barcodes', 'mahlzeit_stock', 'mahlzeit_settings'];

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

	/** @return list<int> */
	public function findHouseholds(): array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('id')->from('mahlzeit_households')->executeQuery();
		$ids = array_map(intval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
		$result->closeCursor();
		return $ids;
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

	/** The last revision that changed a dish, null if there has never been one */
	public function getDishRevision(int $household): ?int {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select($qb->func()->max('revision'))
			->from('mahlzeit_dishes')
			->where($qb->expr()->eq('household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->executeQuery();
		$revision = $result->fetchOne();
		$result->closeCursor();
		return $revision === null || $revision === false ? null : (int)$revision;
	}

	/**
	 * Dishes the app shows too: without removed ones, and without leftovers of a removed dish
	 *
	 * @param string $from first day
	 * @param string $to first day after that is not included
	 * @return list<PlannedDish> `original` is the title of the dish they are left over from
	 */
	public function findPlannedDishes(int $household, string $from, string $to): array {
		$qb = $this->db->getQueryBuilder();
		$result = $qb->select('d.id', 'd.day', 'd.title', 'd.ingredients', 'd.url', 'd.leftovers_of')
			->selectAlias('o.title', 'original')
			->from('mahlzeit_dishes', 'd')
			->leftJoin('d', 'mahlzeit_dishes', 'o', $qb->expr()->andX(
				$qb->expr()->eq('o.household_id', 'd.household_id'),
				$qb->expr()->eq('o.id', 'd.leftovers_of'),
				$qb->expr()->isNull('o.deleted_at'),
			))
			->where($qb->expr()->eq('d.household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			->andWhere($qb->expr()->isNull('d.deleted_at'))
			->andWhere($qb->expr()->gte('d.day', $qb->createNamedParameter($from)))
			->andWhere($qb->expr()->lt('d.day', $qb->createNamedParameter($to)))
			->executeQuery();
		$dishes = [];
		while (($row = $result->fetch()) !== false) {
			if ((string)$row['leftovers_of'] !== '' && $row['original'] === null) {
				continue;
			}
			$dishes[] = [
				'id' => (string)$row['id'],
				'day' => (string)$row['day'],
				'title' => (string)$row['title'],
				'ingredients' => (string)$row['ingredients'],
				'url' => (string)$row['url'],
				'original' => $row['original'] === null ? null : (string)$row['original'],
			];
		}
		$result->closeCursor();
		return $dishes;
	}

	/** @return list<string> ids, also of removed dishes and of leftovers whose original has changed */
	public function findChangedDishes(int $household, int $since): array {
		$qb = $this->db->getQueryBuilder();
		$revision = $qb->createNamedParameter($since, IQueryBuilder::PARAM_INT);
		$result = $qb->select('d.id')
			->from('mahlzeit_dishes', 'd')
			->leftJoin('d', 'mahlzeit_dishes', 'o', $qb->expr()->andX(
				$qb->expr()->eq('o.household_id', 'd.household_id'),
				$qb->expr()->eq('o.id', 'd.leftovers_of'),
			))
			->where($qb->expr()->eq('d.household_id', $qb->createNamedParameter($household, IQueryBuilder::PARAM_INT)))
			// Those in the collection were never in a calendar
			->andWhere($qb->expr()->neq('d.day', $qb->createNamedParameter('')))
			->andWhere($qb->expr()->orX($qb->expr()->gt('d.revision', $revision), $qb->expr()->gt('o.revision', $revision)))
			->executeQuery();
		$ids = array_map(strval(...), $result->fetchAll(\PDO::FETCH_COLUMN));
		$result->closeCursor();
		return $ids;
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
