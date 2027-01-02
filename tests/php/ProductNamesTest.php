<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use OCA\Mahlzeit\Controller\BarcodeController;
use OCA\Mahlzeit\Service\ProductNames;
use OCA\Mahlzeit\Service\RecipePage;
use OCP\App\IAppManager;
use OCP\AppFramework\OCS\OCSBadRequestException;
use OCP\AppFramework\OCS\OCSNotFoundException;
use OCP\IL10N;
use OCP\IRequest;
use OCP\Server;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class ProductNamesTest extends TestCase {
	/** @var list<array{string, array<string, string>}> */
	private array $requests = [];

	private function controller(?string $answer): BarcodeController {
		$page = $this->createMock(RecipePage::class);
		$page->method('load')->willReturnCallback(function (string $url, array $headers) use ($answer): ?string {
			$this->requests[] = [$url, $headers];
			return $answer;
		});
		$l = $this->createMock(IL10N::class);
		$l->method('getLanguageCode')->willReturn('de_DE');
		return new BarcodeController($this->createMock(IRequest::class), new ProductNames($page, Server::get(IAppManager::class), $l));
	}

	public static function answers(): array {
		return [
			'own language first' => ['{"product":{"product_name":"Ice tea","product_name_de":" Eistee\\n Zitrone "}}', 'Eistee Zitrone'],
			'else any' => ['{"product":{"product_name":"Shampooing","product_name_de":""}}', 'Shampooing'],
			'long' => ['{"product":{"product_name":"' . str_repeat('ä', 300) . '"}}', str_repeat('ä', 255)],
			'without a name' => ['{"product":{}}', null],
			'nonsense' => ['{"product":{"product_name":["a"],"product_name_de":5}}', null],
			'another page' => ['<html>', null],
			'no answer' => [null, null],
		];
	}

	#[DataProvider('answers')]
	public function testName(?string $answer, ?string $name): void {
		if ($name === null) {
			$this->expectException(OCSNotFoundException::class);
		}
		$this->assertSame(['name' => $name], $this->controller($answer)->find('4062139009954')->getData());
	}

	public function testSendsOnlyTheNumber(): void {
		$this->controller('{"product":{"product_name":"Eistee"}}')->find('4062139009954');
		[[$url, $headers]] = $this->requests;
		$this->assertSame('https://world.openfoodfacts.org/api/v3.6/product/4062139009954?product_type=all&fields=product_name_de%2Cproduct_name', $url);
		$this->assertSame(['Accept', 'User-Agent'], array_keys($headers));
		$this->assertMatchesRegularExpression('~^Mahlzeit/[\d.]+ \(https://github\.com/juliusknorr/mahlzeit\)$~', $headers['User-Agent']);
	}

	#[DataProvider('nonsense')]
	public function testAsksOnlyForBarcodes(string $code): void {
		try {
			$this->controller(null)->find($code);
			$this->fail('Should be refused');
		} catch (OCSBadRequestException) {
			$this->assertSame([], $this->requests);
		}
	}

	public static function nonsense(): array {
		return [[''], ['123'], ['../../40062139'], ["4062139009954\n"], ['40621390099541'], ['4062139a']];
	}
}
