<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\DB\Types;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

class Version000700Date20270102120000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('mahlzeit_shops')) {
			return null;
		}

		$table = $schema->createTable('mahlzeit_shops');
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$table->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 64]);
		// Both are category ids with commas in between
		$table->addColumn('category_order', Types::TEXT, ['notnull' => false]);
		$table->addColumn('categories_off', Types::TEXT, ['notnull' => false]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$table->setPrimaryKey(['household_id', 'id']);
		$table->addIndex(['household_id', 'revision'], 'mahlzeit_shops_rev');

		return $schema;
	}
}
