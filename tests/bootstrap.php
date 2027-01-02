<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// The tests use the real database of the Nextcloud this app is installed in
require_once (getenv('NEXTCLOUD_ROOT') ?: __DIR__ . '/../../..') . '/lib/base.php';
foreach (['dav', 'notifications', 'mahlzeit'] as $app) {
	\OCP\Server::get(\OCP\App\IAppManager::class)->loadApp($app);
}
