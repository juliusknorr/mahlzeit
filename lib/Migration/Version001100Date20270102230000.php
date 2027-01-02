<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Schema\ITable;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** The pantry */
class Version001100Date20270102230000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('mahlzeit_places')) {
			return null;
		}

		$places = $this->createTable($schema, 'mahlzeit_places');
		$places->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 64]);
		$places->addColumn('position', Types::FLOAT, ['notnull' => true, 'default' => 0]);

		$products = $this->createTable($schema, 'mahlzeit_products');
		$products->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 255]);
		$products->addColumn('category_id', Types::STRING, ['notnull' => false, 'length' => 36, 'default' => '']);
		// Where it was put last
		$products->addColumn('place_id', Types::STRING, ['notnull' => false, 'length' => 36, 'default' => '']);
		$products->addColumn('minimum', Types::INTEGER, ['notnull' => true, 'default' => 1]);

		// The id is the number below the bars
		$barcodes = $this->createTable($schema, 'mahlzeit_barcodes');
		$barcodes->addColumn('product_id', Types::STRING, ['notnull' => true, 'length' => 36]);

		$stock = $this->createTable($schema, 'mahlzeit_stock');
		$stock->addColumn('product_id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$stock->addColumn('place_id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$stock->addColumn('pack_count', Types::INTEGER, ['notnull' => true, 'default' => 0]);
		// 0 empty, 1 low, 2 there
		$stock->addColumn('stock_level', Types::INTEGER, ['notnull' => true, 'default' => 0]);

		$settings = $this->createTable($schema, 'mahlzeit_settings');
		$settings->addColumn('setting_value', Types::STRING, ['notnull' => true, 'length' => 64]);

		return $schema;
	}

	/** What everything in the sync has */
	private function createTable(ISchemaWrapper $schema, string $name): ITable {
		$table = $schema->createTable($name);
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$table->setPrimaryKey(['household_id', 'id']);
		$table->addIndex(['household_id', 'revision'], $name . '_rev');
		return $table;
	}
}
