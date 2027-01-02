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
 * @psalm-type MahlzeitItem = array{id: string, name: string, amount: string, categoryId: string, dishId: string, picture: string, done: bool, createdAt: int, deleted: bool}
 * @psalm-type MahlzeitCategory = array{id: string, name: string, position: float, deleted: bool}
 * @psalm-type MahlzeitDish = array{id: string, day: string, position: float, title: string, ingredients: string, servings: int, scaling: string, url: string, leftoversOf: string, deleted: bool}
 * @psalm-type MahlzeitShop = array{id: string, name: string, order: list<string>, off: list<string>, deleted: bool}
 * @psalm-type MahlzeitPlace = array{id: string, name: string, position: float, deleted: bool}
 * @psalm-type MahlzeitProduct = array{id: string, name: string, categoryId: string, placeId: string, minimum: int, deleted: bool}
 * @psalm-type MahlzeitBarcode = array{id: string, productId: string, deleted: bool}
 * @psalm-type MahlzeitStock = array{id: string, productId: string, placeId: string, count: int, level: int, deleted: bool}
 * @psalm-type MahlzeitSetting = array{id: string, value: string, deleted: bool}
 * @psalm-type MahlzeitSync = array{household: string, revision: int, reset: bool, items: list<MahlzeitItem>, categories: list<MahlzeitCategory>, dishes: list<MahlzeitDish>, shops: list<MahlzeitShop>, places: list<MahlzeitPlace>, products: list<MahlzeitProduct>, barcodes: list<MahlzeitBarcode>, stock: list<MahlzeitStock>, settings: list<MahlzeitSetting>}
 */
class SyncService {
	use TTransactional;

	private const array TABLES = ['item' => 'mahlzeit_items', 'category' => 'mahlzeit_categories', 'dish' => 'mahlzeit_dishes', 'shop' => 'mahlzeit_shops',
		'place' => 'mahlzeit_places', 'product' => 'mahlzeit_products', 'barcode' => 'mahlzeit_barcodes', 'stock' => 'mahlzeit_stock', 'setting' => 'mahlzeit_settings'];

	/** Without these there is nothing to save yet, everything else needs a name */
	private const array REQUIRED = ['mahlzeit_barcodes' => ['product_id'], 'mahlzeit_stock' => ['product_id', 'place_id'], 'mahlzeit_settings' => ['setting_value']];
	private const string ID = '/^[A-Za-z0-9-]{1,36}$/D';

	/** Also in src/DishSidebar.vue */
	private const int MAX_INGREDIENTS = 4000;

	/** Per shop, further ones are shown at the end */
	private const int MAX_CATEGORIES = 200;

	/** Also in src/servings.ts */
	private const int MAX_SERVINGS = 99;

	/** Also in src/servings.ts */
	private const int MAX_SCALING = 12000;

	/** Also in src/pantry.ts */
	private const int MAX_PACKS = 999;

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
			// The device does not know yet that this account has joined or left a household. Items and
			// dishes keep their ids when somebody joins, so they still fit. Everything else belongs to the household,
			// and products and places can have become one with those of the others.
			$since = 0;
			$changes = array_filter($changes, static fn (mixed $change): bool => is_array($change) && in_array($change['type'] ?? null, ['item', 'dish'], true));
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
		// Most requests only ask if there is something new
		$newer = fn (string $type): array => $since === $revision ? [] : $this->repository->findNewer(self::TABLES[$type], $id, $since);
		return [
			'household' => (string)$id,
			'revision' => $revision,
			'reset' => $since === 0,
			'items' => array_map($this->formatItem(...), $newer('item')),
			'categories' => array_map($this->formatCategory(...), $newer('category')),
			'dishes' => array_map($this->formatDish(...), $newer('dish')),
			'shops' => array_map($this->formatShop(...), $newer('shop')),
			'places' => array_map($this->formatCategory(...), $newer('place')),
			'products' => array_map($this->formatProduct(...), $newer('product')),
			'barcodes' => array_map($this->formatBarcode(...), $newer('barcode')),
			'stock' => array_map($this->formatStock(...), $newer('stock')),
			'settings' => array_map($this->formatSetting(...), $newer('setting')),
		];
	}

	/** The household of an account, a new one with the starter categories if it has none */
	public function getHousehold(string $userId): int {
		return $this->repository->findHousehold($userId) ?? $this->createHousehold($userId);
	}

	/** Items keep their ids: changes still waiting on a device of the joining account fit afterwards */
	public function copyOpenItems(int $from, int $to, int $revision): void {
		$categories = $this->matchNames('mahlzeit_categories', $from, $to);
		foreach ($this->repository->findNewer('mahlzeit_items', $from, 0) as $item) {
			if ($item['deleted_at'] !== null || (bool)$item['done'] || $this->repository->exists('mahlzeit_items', $to, (string)$item['id'])) {
				continue;
			}
			$this->repository->insert('mahlzeit_items', $to, (string)$item['id'], [
				'name' => (string)$item['name'],
				'amount' => (string)$item['amount'],
				'category_id' => $categories[(string)$item['category_id']] ?? '',
				'dish_id' => (string)$item['dish_id'],
				'picture' => (string)$item['picture'],
				'done' => false,
				'created_at' => (int)$item['created_at'],
				'revision' => $revision,
			]);
		}
	}

	/** All dishes, so leftovers and items keep the one they belong to. The collection gets those it does not have. */
	public function copyDishes(int $from, int $to, int $revision): void {
		$collected = [];
		foreach ($this->repository->findNewer('mahlzeit_dishes', $to, 0) as $dish) {
			if ($dish['deleted_at'] === null && (string)$dish['day'] === '') {
				$collected[mb_strtolower((string)$dish['title'])] = true;
			}
		}
		foreach ($this->repository->findNewer('mahlzeit_dishes', $from, 0) as $dish) {
			if ((string)$dish['day'] === '' && isset($collected[mb_strtolower((string)$dish['title'])])) {
				continue;
			}
			if ($dish['deleted_at'] !== null || $this->repository->exists('mahlzeit_dishes', $to, (string)$dish['id'])) {
				continue;
			}
			$this->repository->insert('mahlzeit_dishes', $to, (string)$dish['id'], [
				'day' => (string)$dish['day'],
				'position' => (float)$dish['position'],
				'title' => (string)$dish['title'],
				'ingredients' => (string)$dish['ingredients'],
				'servings' => (int)$dish['servings'],
				'scaling' => (string)$dish['scaling'],
				'url' => (string)$dish['url'],
				'leftovers_of' => (string)$dish['leftovers_of'],
				'revision' => $revision,
			]);
		}
	}

	/**
	 * Places and products with the same name become one. Its packs are added up, this happens once and not in the sync.
	 */
	public function copyPantry(int $from, int $to, int $revision): void {
		$categories = $this->matchNames('mahlzeit_categories', $from, $to);
		$places = $this->matchNames('mahlzeit_places', $from, $to);
		$products = $this->matchNames('mahlzeit_products', $from, $to);

		// Another phone can have put something in a place that was removed
		$live = array_column($this->findLive('mahlzeit_products', $from), 'id', 'id');
		$used = [];
		foreach ($this->findLive('mahlzeit_stock', $from) as $row) {
			if (isset($live[$row['product_id']]) && ((int)$row['pack_count'] > 0 || (int)$row['stock_level'] > 0)) {
				$used[$row['place_id']] = true;
			}
		}
		foreach ($this->repository->findNewer('mahlzeit_places', $from, 0) as $place) {
			$id = (string)$place['id'];
			if (!isset($places[$id]) && ($place['deleted_at'] === null || isset($used[$id]))) {
				$places[$id] = $id;
				$this->save('mahlzeit_places', $to, $id, ['name' => (string)$place['name'], 'position' => (float)$place['position'], 'deleted_at' => null, 'revision' => $revision]);
			}
		}
		foreach ($this->findLive('mahlzeit_products', $from) as $product) {
			$id = (string)$product['id'];
			if (!isset($products[$id])) {
				$products[$id] = $id;
				$this->save('mahlzeit_products', $to, $id, [
					'name' => (string)$product['name'],
					'category_id' => $categories[(string)$product['category_id']] ?? '',
					'place_id' => $places[(string)$product['place_id']] ?? '',
					'minimum' => (int)$product['minimum'],
					'deleted_at' => null,
					'revision' => $revision,
				]);
			}
		}
		$known = array_column($this->findLive('mahlzeit_barcodes', $to), 'id', 'id');
		foreach ($this->findLive('mahlzeit_barcodes', $from) as $barcode) {
			$product = $products[(string)$barcode['product_id']] ?? null;
			if ($product !== null && !isset($known[$barcode['id']])) {
				$this->save('mahlzeit_barcodes', $to, (string)$barcode['id'], ['product_id' => $product, 'deleted_at' => null, 'revision' => $revision]);
			}
		}
		$stock = [];
		foreach ($this->findLive('mahlzeit_stock', $to) as $row) {
			$stock[$row['product_id'] . ' ' . $row['place_id']] = $row;
		}
		foreach ($this->findLive('mahlzeit_stock', $from) as $row) {
			$product = $products[(string)$row['product_id']] ?? null;
			$place = $places[(string)$row['place_id']] ?? null;
			if ($product === null || $place === null) {
				continue;
			}
			$there = $stock[$product . ' ' . $place] ?? null;
			$id = (string)($there ?? $row)['id'];
			$values = [
				'product_id' => $product,
				'place_id' => $place,
				'pack_count' => min(self::MAX_PACKS, (int)$row['pack_count'] + (int)($there['pack_count'] ?? 0)),
				'stock_level' => max((int)$row['stock_level'], (int)($there['stock_level'] ?? 0)),
				'deleted_at' => null,
				'revision' => $revision,
			];
			$this->save('mahlzeit_stock', $to, $id, $values);
			// Two products or places can have become the same one
			$stock[$product . ' ' . $place] = ['id' => $id] + $values;
		}
		// Who had a pantry goes on counting the same way
		if (!$this->repository->exists('mahlzeit_settings', $to, 'pantry')) {
			foreach ($this->findLive('mahlzeit_settings', $from) as $setting) {
				$this->save('mahlzeit_settings', $to, (string)$setting['id'], ['setting_value' => (string)$setting['setting_value'], 'deleted_at' => null, 'revision' => $revision]);
			}
		}
	}

	/**
	 * @param 'mahlzeit_categories'|'mahlzeit_places'|'mahlzeit_products' $table
	 * @return array<array-key, string> ids of one household => ids of the other one, by id or else by name
	 */
	private function matchNames(string $table, int $from, int $to): array {
		$target = $this->findLive($table, $to);
		$ids = array_column($target, 'id', 'id');
		$idsByName = [];
		foreach ($target as $row) {
			$idsByName[mb_strtolower((string)$row['name'])] = $row['id'];
		}
		$matches = [];
		// Something can still be in a removed category or place. Removed products must not come back.
		foreach ($table === 'mahlzeit_products' ? $this->findLive($table, $from) : $this->repository->findNewer($table, $from, 0) as $row) {
			$match = $ids[$row['id']] ?? $idsByName[mb_strtolower((string)$row['name'])] ?? null;
			if ($match !== null) {
				$matches[(string)$row['id']] = (string)$match;
			}
		}
		return $matches;
	}

	/**
	 * @param value-of<self::TABLES> $table
	 * @return array<int, array<string, mixed>>
	 */
	private function findLive(string $table, int $household): array {
		return array_filter($this->repository->findNewer($table, $household, 0), static fn (array $row): bool => $row['deleted_at'] === null);
	}

	/**
	 * @param value-of<self::TABLES> $table
	 * @param array<string, string|bool|float|int|null> $values
	 */
	private function save(string $table, int $household, string $id, array $values): void {
		if ($this->repository->exists($table, $household, $id)) {
			$this->repository->update($table, $household, $id, $values);
		} else {
			$this->repository->insert($table, $household, $id, $values);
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
			'pets' => $this->l->t('Pets'),
			'home' => $this->l->t('Home and garden'),
		];
	}

	private function apply(int $household, int $revision, mixed $change): void {
		if (!is_array($change)
			|| !is_string($change['type'] ?? null) || !isset(self::TABLES[$change['type']])
			|| !is_string($change['id'] ?? null) || preg_match(self::ID, $change['id']) !== 1
			|| !is_array($change['fields'] ?? null)) {
			return;
		}
		$table = self::TABLES[$change['type']];
		$fields = $change['fields'];
		$values = match ($table) {
			'mahlzeit_items' => $this->itemValues($fields),
			'mahlzeit_categories' => $this->categoryValues($fields),
			'mahlzeit_dishes' => $this->dishValues($fields),
			'mahlzeit_shops' => $this->shopValues($fields),
			'mahlzeit_places' => $this->categoryValues($fields),
			'mahlzeit_products' => $this->productValues($fields),
			'mahlzeit_barcodes' => $this->ids($fields, ['productId' => 'product_id']),
			'mahlzeit_stock' => $this->stockValues($fields),
			'mahlzeit_settings' => is_string($fields['value'] ?? null) ? ['setting_value' => mb_substr($fields['value'], 0, 64)] : [],
		};
		if (is_bool($fields['deleted'] ?? null)) {
			$values['deleted_at'] = $fields['deleted'] ? $this->time->getTime() : null;
		}
		if ($values === []) {
			return;
		}
		$values['revision'] = $revision;

		if ($this->repository->exists($table, $household, $change['id'])) {
			$this->repository->update($table, $household, $change['id'], $values);
			if ($table === 'mahlzeit_dishes' && isset($values['deleted_at'])) {
				$this->repository->removeLeftovers($household, $change['id'], $this->time->getTime(), $revision);
			}
		} elseif ($table === 'mahlzeit_dishes') {
			$this->insertDish($household, $change['id'], $values, $fields);
		} elseif (array_diff(self::REQUIRED[$table] ?? ['name'], array_keys($values)) === []) {
			if ($change['type'] === 'item') {
				$createdAt = $fields['createdAt'] ?? null;
				$values['created_at'] = is_int($createdAt) && $createdAt > 0 ? $createdAt : $this->time->getTime() * 1000;
			}
			$this->repository->insert($table, $household, $change['id'], $values);
		}
	}

	/**
	 * A dish without a day is not in the plan, it is in the collection the next ones are planned from
	 *
	 * @param array<string, string|bool|float|int|null> $values
	 */
	private function insertDish(int $household, string $id, array $values, array $fields): void {
		$leftoversOf = $fields['leftoversOf'] ?? '';
		if (($fields['day'] ?? null) === '' && $leftoversOf === '') {
			$values['day'] = '';
		}
		if (!isset($values['day'])) {
			return;
		}
		if (is_string($leftoversOf) && $leftoversOf !== '') {
			$original = $this->repository->find('mahlzeit_dishes', $household, $leftoversOf);
			if ($original === null || (string)$original['leftovers_of'] !== '') {
				return;
			}
			$values['leftovers_of'] = $leftoversOf;
			if ($original['deleted_at'] !== null) {
				// Planned on one device while another one removed the dish
				$values['deleted_at'] = $this->time->getTime();
			}
		} elseif (!isset($values['title'])) {
			return;
		}
		$this->repository->insert('mahlzeit_dishes', $household, $id, $values);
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
		if (is_string($fields['dishId'] ?? null)) {
			$values['dish_id'] = mb_substr($fields['dishId'], 0, 36);
		}
		// Names of src/pictures.json, the devices ignore those they do not know
		if (is_string($fields['picture'] ?? null) && preg_match('/^[a-z0-9-]{0,32}$/D', $fields['picture']) === 1) {
			$values['picture'] = $fields['picture'];
		}
		if (is_bool($fields['done'] ?? null)) {
			$values['done'] = $fields['done'];
		}
		return $values;
	}

	/** @return array<string, string|bool|float|int|null> */
	private function categoryValues(array $fields): array {
		return $this->name($fields, 64) + $this->position($fields);
	}

	/** @return array<string, string|bool|float|int|null> */
	private function dishValues(array $fields): array {
		$values = $this->position($fields);
		$day = $fields['day'] ?? null;
		if (is_string($day) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D', $day, $parts) === 1
			&& checkdate((int)$parts[2], (int)$parts[3], (int)$parts[1])) {
			$values['day'] = $day;
		}
		$title = is_string($fields['title'] ?? null) ? trim($fields['title']) : '';
		if ($title !== '') {
			$values['title'] = mb_substr($title, 0, 255);
		}
		if (is_string($fields['ingredients'] ?? null)) {
			$values['ingredients'] = mb_substr(trim($fields['ingredients']), 0, self::MAX_INGREDIENTS);
			// A version that does not know servings may have entered another recipe, the old number would be wrong
			$values['servings'] = 0;
			$values['scaling'] = '';
		}
		// What the ingredients are written for, 0 for unknown
		$servings = $fields['servings'] ?? null;
		if (is_int($servings) && $servings >= 0 && $servings <= self::MAX_SERVINGS) {
			$values['servings'] = $servings;
		}
		// Only the devices read it. Cut off it would be broken, without it scaling starts from the amounts in the text.
		if (is_string($fields['scaling'] ?? null)) {
			$values['scaling'] = mb_strlen($fields['scaling']) <= self::MAX_SCALING ? $fields['scaling'] : '';
		}
		// Becomes a link for everybody in the household
		$url = $fields['url'] ?? null;
		if (is_string($url) && ($url === '' || RecipePage::isWebAddress($url))) {
			$values['url'] = $url;
		}
		return $values;
	}

	/**
	 * Each list is saved as a whole, the last one wins. Merging the moves of two people would give an order
	 * nobody wanted.
	 *
	 * @return array<string, string|bool|float|int|null>
	 */
	private function shopValues(array $fields): array {
		$values = $this->name($fields, 64);
		foreach (['order' => 'category_order', 'off' => 'categories_off'] as $field => $column) {
			if (is_array($fields[$field] ?? null)) {
				$ids = array_filter($fields[$field], static fn (mixed $id): bool => is_string($id) && preg_match(self::ID, $id) === 1);
				$values[$column] = implode(',', array_slice(array_unique($ids), 0, self::MAX_CATEGORIES));
			}
		}
		return $values;
	}

	/** @return array<string, string|bool|float|int|null> */
	private function productValues(array $fields): array {
		$values = $this->name($fields, 255) + $this->ids($fields, ['placeId' => 'place_id']);
		if (is_string($fields['categoryId'] ?? null)) {
			$values['category_id'] = mb_substr($fields['categoryId'], 0, 36);
		}
		$minimum = $fields['minimum'] ?? null;
		if (is_int($minimum) && $minimum >= 1 && $minimum <= self::MAX_PACKS) {
			$values['minimum'] = $minimum;
		}
		return $values;
	}

	/** @return array<string, string|bool|float|int|null> */
	private function stockValues(array $fields): array {
		$values = $this->ids($fields, ['productId' => 'product_id', 'placeId' => 'place_id']);
		foreach (['count' => ['pack_count', self::MAX_PACKS], 'level' => ['stock_level', 2]] as $field => [$column, $max]) {
			$value = $fields[$field] ?? null;
			if (is_int($value) && $value >= 0 && $value <= $max) {
				$values[$column] = $value;
			}
		}
		return $values;
	}

	/**
	 * @param array<string, string> $columns field => column
	 * @return array<string, string>
	 */
	private function ids(array $fields, array $columns): array {
		$values = [];
		foreach ($columns as $field => $column) {
			$id = $fields[$field] ?? null;
			if (is_string($id) && preg_match(self::ID, $id) === 1) {
				$values[$column] = $id;
			}
		}
		return $values;
	}

	/** @return array<string, float> */
	private function position(array $fields): array {
		$position = $fields['position'] ?? null;
		// 1e999 in JSON arrives as infinite
		return (is_int($position) || is_float($position)) && is_finite($position) ? ['position' => (float)$position] : [];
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
			'dishId' => (string)$row['dish_id'],
			'picture' => (string)$row['picture'],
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

	/** @return MahlzeitDish */
	private function formatDish(array $row): array {
		return [
			'id' => (string)$row['id'],
			'day' => (string)$row['day'],
			'position' => (float)$row['position'],
			'title' => (string)$row['title'],
			'ingredients' => (string)$row['ingredients'],
			'servings' => (int)$row['servings'],
			'scaling' => (string)$row['scaling'],
			'url' => (string)$row['url'],
			'leftoversOf' => (string)$row['leftovers_of'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitShop */
	private function formatShop(array $row): array {
		$ids = static fn (mixed $text): array => (string)$text === '' ? [] : explode(',', (string)$text);
		return [
			'id' => (string)$row['id'],
			'name' => (string)$row['name'],
			'order' => $ids($row['category_order']),
			'off' => $ids($row['categories_off']),
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitProduct */
	private function formatProduct(array $row): array {
		return [
			'id' => (string)$row['id'],
			'name' => (string)$row['name'],
			'categoryId' => (string)$row['category_id'],
			'placeId' => (string)$row['place_id'],
			'minimum' => (int)$row['minimum'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitBarcode */
	private function formatBarcode(array $row): array {
		return [
			'id' => (string)$row['id'],
			'productId' => (string)$row['product_id'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitStock */
	private function formatStock(array $row): array {
		return [
			'id' => (string)$row['id'],
			'productId' => (string)$row['product_id'],
			'placeId' => (string)$row['place_id'],
			'count' => (int)$row['pack_count'],
			'level' => (int)$row['stock_level'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}

	/** @return MahlzeitSetting */
	private function formatSetting(array $row): array {
		return [
			'id' => (string)$row['id'],
			'value' => (string)$row['setting_value'],
			'deleted' => $row['deleted_at'] !== null,
		];
	}
}
