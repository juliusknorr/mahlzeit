<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

use GuzzleHttp\Psr7\FnStream;
use GuzzleHttp\Psr7\Utils;
use OCP\Http\Client\IClientService;
use Psr\Log\LoggerInterface;

/**
 * Loads a page somebody else has chosen, so nothing about it can be trusted. The HTTP client of Nextcloud
 * refuses local addresses, for the address itself, every redirect and what the DNS answers.
 */
class RecipePage {
	/** Also the size of the column in mahlzeit_dishes and in src/recipe.ts */
	private const int MAX_URL = 2000;
	private const int MAX_BYTES = 5 * 1024 * 1024;
	/** Seconds, for every redirect again */
	private const int TIMEOUT = 8;

	public function __construct(
		private IClientService $clients,
		private LoggerInterface $logger,
	) {
	}

	public static function isWebAddress(string $url): bool {
		return strlen($url) <= self::MAX_URL
			&& preg_match('~^https?://~i', $url) === 1
			&& filter_var($url, FILTER_VALIDATE_URL) !== false
			&& parse_url($url, PHP_URL_USER) === null;
	}

	/**
	 * @param array<string, string> $headers
	 * @return ?string null when it did not work, the reason is only for the log
	 */
	public function load(string $url, array $headers = ['Accept' => 'text/html']): ?string {
		$html = '';
		// The client has no size limit and ignores "stream". Taking less than offered makes curl stop, and as
		// this runs after unpacking, a small compressed page cannot grow without end either.
		$sink = FnStream::decorate(Utils::streamFor(''), ['write' => static function (string $chunk) use (&$html): int {
			if (strlen($html) + strlen($chunk) > self::MAX_BYTES) {
				return 0;
			}
			$html .= $chunk;
			return strlen($chunk);
		}]);
		try {
			$this->clients->newClient()->get($url, [
				'timeout' => self::TIMEOUT,
				'connect_timeout' => 5,
				'allow_redirects' => ['max' => 3, 'protocols' => ['http', 'https']],
				'headers' => $headers,
				'sink' => $sink,
				// Drop the body of a redirect
				'on_headers' => static function () use (&$html): void {
					$html = '';
				},
			]);
		} catch (\Exception $e) {
			// The message and the trace contain the full address
			$this->logger->info('Page on {host} could not be loaded: {reason}', [
				'host' => (string)parse_url($url, PHP_URL_HOST),
				'reason' => $e::class . ' ' . (string)$e->getCode(),
			]);
			return null;
		}
		return $html;
	}
}
