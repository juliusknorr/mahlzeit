<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Controller\PageController;
use OCA\Theming\Controller\ThemingController;
use OCP\Server;
use PHPUnit\Framework\TestCase;

class PageControllerTest extends TestCase {
	public function testAllowsTheScanner(): void {
		$headers = Server::get(PageController::class)->index()->getHeaders();
		self::assertStringContainsString("camera 'self'", $headers['Feature-Policy']);
		self::assertStringContainsString("'wasm-unsafe-eval'", $headers['Content-Security-Policy']);
	}

	public function testManifestIsTheOneOfThemingPlusSharing(): void {
		$theming = Server::get(ThemingController::class)->getManifest('mahlzeit');
		$response = Server::get(PageController::class)->manifest();
		$manifest = $response->getData();

		// The id comes from start_url and the scope from its folder, as long as the manifest names neither
		self::assertArrayNotHasKey('id', $manifest);
		self::assertArrayNotHasKey('scope', $manifest);
		self::assertStringEndsWith('/apps/mahlzeit/', $manifest['start_url']);
		self::assertSame([
			'action' => $manifest['start_url'],
			'method' => 'GET',
			'enctype' => 'application/x-www-form-urlencoded',
			'params' => ['title' => 'title', 'text' => 'text', 'url' => 'url'],
		], $manifest['share_target']);

		unset($manifest['share_target']);
		self::assertSame($theming->getData(), $manifest);
		self::assertSame($theming->getHeaders()['Cache-Control'], $response->getHeaders()['Cache-Control']);
	}
}
