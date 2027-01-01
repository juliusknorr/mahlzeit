<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Tests;

use GuzzleHttp\Promise\Create;
use GuzzleHttp\Psr7\Response;
use OC\Http\Client\ClientService;
use OCA\Mahlzeit\Controller\RecipeController;
use OCA\Mahlzeit\Service\RecipePage;
use OCA\Mahlzeit\Service\RecipeParser;
use OCP\AppFramework\OCS\OCSException;
use OCP\Http\Client\IClientService;
use OCP\IConfig;
use OCP\IRequest;
use OCP\Server;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\RequestInterface;
use Psr\Log\AbstractLogger;

/** Loads from a real web server on this machine, only the protection against exactly that is switched off */
class RecipePageTest extends TestCase {
	/** @var resource */
	private static $server;
	private static string $base;
	private static string $hits;
	/** @var list<string> */
	private array $log = [];

	public static function setUpBeforeClass(): void {
		self::$hits = (string)tempnam(sys_get_temp_dir(), 'mahlzeit');
		$socket = stream_socket_server('tcp://127.0.0.1:0');
		$address = (string)stream_socket_get_name($socket, false);
		fclose($socket);
		self::$base = "http://$address";
		$server = proc_open([PHP_BINARY, '-S', $address, __DIR__ . '/fixtures/pages.php'], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, null, ['HITS' => self::$hits]);
		self::assertIsResource($server);
		self::$server = $server;
		for ($i = 0; $i < 50 && @file_get_contents(self::$base . '/page') === false; $i++) {
			usleep(100_000);
		}
	}

	public static function tearDownAfterClass(): void {
		proc_terminate(self::$server);
		unlink(self::$hits);
	}

	protected function setUp(): void {
		file_put_contents(self::$hits, '');
		Server::get(IConfig::class)->setSystemValue('allow_local_remote_servers', true);
	}

	protected function tearDown(): void {
		Server::get(IConfig::class)->deleteSystemValue('allow_local_remote_servers');
		Server::get(IConfig::class)->deleteSystemValue('dns_pinning');
	}

	private function load(string $url, ?IClientService $clients = null): ?string {
		$logger = new class($this->log) extends AbstractLogger {
			public function __construct(
				private array &$log,
			) {
			}

			public function log($level, string|\Stringable $message, array $context = []): void {
				$this->log[] = $message . json_encode($context);
			}
		};
		return (new RecipePage($clients ?? Server::get(IClientService::class), $logger))->load($url);
	}

	private function hits(): array {
		return file(self::$hits, FILE_IGNORE_NEW_LINES) ?: [];
	}

	public function testRedirects(): void {
		$this->assertSame('page', $this->load(self::$base . '/redirect/2'), 'three redirects, without their bodies');
		$this->assertNull($this->load(self::$base . '/redirect/3'), 'four redirects');
		$this->assertNull($this->load(self::$base . '/file'), 'only http and https');
	}

	public function testSendsNothingPersonal(): void {
		$headers = json_decode((string)$this->load(self::$base . '/request'), true);
		$this->assertEqualsCanonicalizing(['host', 'accept', 'accept-encoding', 'user-agent'], array_keys($headers));
	}

	public function testStopsWhileLoading(): void {
		$this->assertNull($this->load(self::$base . '/big'));
		usleep(200_000);
		// What is on its way in the buffers of the connection comes on top of the 5 MB
		$this->assertLessThan(25, count($this->hits()));
	}

	public function testSizeCountsAfterUnpacking(): void {
		$before = memory_get_peak_usage();
		$this->assertNull($this->load(self::$base . '/bomb'));
		$this->assertLessThan(20 * 1024 * 1024, memory_get_peak_usage() - $before);
	}

	public function testTimeout(): void {
		$start = microtime(true);
		$this->assertNull($this->load(self::$base . '/slow'));
		$this->assertLessThan(10, microtime(true) - $start);
	}

	public function testLogsNoAddressAndNoContent(): void {
		$this->assertNull($this->load(self::$base . '/missing?token=private'));
		$this->assertCount(1, $this->log);
		$this->assertStringContainsString('127.0.0.1', $this->log[0]);
		$this->assertStringNotContainsString('private', $this->log[0]);
		$this->assertStringNotContainsString('secret', $this->log[0]);
	}

	public function testLocalAddressesAreRefused(): void {
		Server::get(IConfig::class)->deleteSystemValue('allow_local_remote_servers');
		$port = (string)parse_url(self::$base, PHP_URL_PORT);
		foreach (['127.0.0.1', 'localhost', '2130706433', '0x7f.1', '[::1]', '[::ffff:127.0.0.1]', '169.254.169.254'] as $host) {
			$this->assertNull($this->load("http://$host:$port/page"), $host);
		}
		$this->assertSame([], $this->hits());
	}

	public function testRedirectsToLocalAddressesAreRefused(): void {
		$config = Server::get(IConfig::class);
		$config->deleteSystemValue('allow_local_remote_servers');
		// example.com is answered here, without DNS
		$config->setSystemValue('dns_pinning', false);
		$requested = [];
		$handler = static function (RequestInterface $request) use (&$requested) {
			$requested[] = (string)$request->getUri();
			return Create::promiseFor(new Response(302, ['Location' => self::$base . '/page']));
		};
		$clients = $this->createMock(IClientService::class);
		$clients->method('newClient')->willReturn(Server::get(ClientService::class)->newClient($handler));
		$this->assertNull($this->load('http://example.com/', $clients));
		$this->assertSame(['http://example.com/'], $requested);
		$this->assertSame([], $this->hits());
	}

	public static function addresses(): array {
		return [
			['https://example.com/recipe?id=1#top', true],
			['HTTP://example.com', true],
			['https://example.com/' . str_repeat('a', 2000), false],
			['https://anna:secret@example.com/', false],
			['https://anna@example.com/', false],
			['ftp://example.com/', false],
			['file:///etc/passwd', false],
			['javascript:alert(1)//http://example.com', false],
			["https://example.com/\njavascript:", false],
			['https://', false],
			['example.com', false],
			['', false],
		];
	}

	#[DataProvider('addresses')]
	public function testIsWebAddress(string $url, bool $expected): void {
		$this->assertSame($expected, RecipePage::isWebAddress($url));
	}

	public static function errors(): array {
		return [
			['ftp://example.com/', 400, 'Not a web address'],
			['/missing', 404, 'The page could not be loaded'],
			['/page', 422, 'The page has no recipe data'],
		];
	}

	#[DataProvider('errors')]
	public function testErrorsSayNothingAboutThePage(string $url, int $code, string $message): void {
		$controller = new RecipeController($this->createMock(IRequest::class), Server::get(RecipePage::class), new RecipeParser());
		try {
			$controller->import(str_starts_with($url, '/') ? self::$base . $url : $url);
			$this->fail('Should be refused');
		} catch (OCSException $e) {
			$this->assertSame($message, $e->getMessage());
			$this->assertSame($code, $e->getCode());
		}
	}
}
