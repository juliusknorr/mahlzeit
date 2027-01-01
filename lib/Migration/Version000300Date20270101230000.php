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

class Version000300Date20270101230000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('mahlzeit_dishes')) {
			return null;
		}

		$table = $schema->createTable('mahlzeit_dishes');
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 36]);
		// Text like 2027-01-31: a day has no time zone
		$table->addColumn('day', Types::STRING, ['notnull' => true, 'length' => 10]);
		$table->addColumn('position', Types::FLOAT, ['notnull' => true, 'default' => 0]);
		$table->addColumn('title', Types::STRING, ['notnull' => false, 'length' => 255]);
		$table->addColumn('ingredients', Types::TEXT, ['notnull' => false]);
		$table->addColumn('leftovers_of', Types::STRING, ['notnull' => false, 'length' => 36]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$table->setPrimaryKey(['household_id', 'id']);
		$table->addIndex(['household_id', 'revision'], 'mahlzeit_dishes_rev');

		$schema->getTable('mahlzeit_items')->addColumn('dish_id', Types::STRING, ['notnull' => false, 'length' => 36]);

		return $schema;
	}
}
