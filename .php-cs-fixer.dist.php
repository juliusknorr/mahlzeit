<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

require_once './vendor/autoload.php';

$config = new Nextcloud\CodingStandard\Config();
$config->getFinder()->in(__DIR__)->notPath(['build', 'node_modules', 'vendor']);
return $config;
