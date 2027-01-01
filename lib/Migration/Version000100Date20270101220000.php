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

class Version000100Date20270101220000 extends SimpleMigrationStep {
	public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
		/** @var ISchemaWrapper $schema */
		$schema = $schemaClosure();
		if ($schema->hasTable('mahlzeit_households')) {
			return null;
		}

		$table = $schema->createTable('mahlzeit_households');
		$table->addColumn('id', Types::BIGINT, ['autoincrement' => true, 'notnull' => true]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true, 'default' => 0]);
		$table->setPrimaryKey(['id']);

		$table = $schema->createTable('mahlzeit_members');
		$table->addColumn('user_id', Types::STRING, ['notnull' => true, 'length' => 64]);
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->setPrimaryKey(['user_id']);
		$table->addIndex(['household_id'], 'mahlzeit_members_hh');

		// Ids come from the devices, so they are only unique within a household
		$table = $schema->createTable('mahlzeit_categories');
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$table->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 64]);
		$table->addColumn('position', Types::FLOAT, ['notnull' => true, 'default' => 0]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$table->setPrimaryKey(['household_id', 'id']);
		$table->addIndex(['household_id', 'revision'], 'mahlzeit_categories_rev');

		$table = $schema->createTable('mahlzeit_items');
		$table->addColumn('household_id', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('id', Types::STRING, ['notnull' => true, 'length' => 36]);
		$table->addColumn('name', Types::STRING, ['notnull' => true, 'length' => 255]);
		$table->addColumn('amount', Types::STRING, ['notnull' => false, 'length' => 64]);
		$table->addColumn('category_id', Types::STRING, ['notnull' => false, 'length' => 36]);
		$table->addColumn('done', Types::BOOLEAN, ['notnull' => false, 'default' => false]);
		$table->addColumn('created_at', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('revision', Types::BIGINT, ['notnull' => true]);
		$table->addColumn('deleted_at', Types::BIGINT, ['notnull' => false]);
		$table->setPrimaryKey(['household_id', 'id']);
		$table->addIndex(['household_id', 'revision'], 'mahlzeit_items_rev');

		return $schema;
	}
}
