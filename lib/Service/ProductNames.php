<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Service;

use OCA\Mahlzeit\AppInfo\Application;
use OCP\App\IAppManager;
use OCP\IL10N;

/**
 * Asks Open Food Facts what a barcode is, together with its sisters for cosmetics, pet food and other things.
 * They get the number, a language and the address of this server, nothing else about the account.
 */
class ProductNames {
	private const string API = 'https://world.openfoodfacts.org/api/v3.6/product/';

	public function __construct(
		private RecipePage $page,
		private IAppManager $apps,
		private IL10N $l,
	) {
	}

	/**
	 * @param string $code 8 or 13 digits
	 * @return ?string null if nobody has entered it there, or there was no answer
	 */
	public function find(string $code): ?string {
		$language = explode('_', $this->l->getLanguageCode())[0];
		$fields = ['product_name_' . $language, 'product_name'];
		$answer = $this->page->load(self::API . $code . '?' . http_build_query(['product_type' => 'all', 'fields' => implode(',', $fields)]), [
			'Accept' => 'application/json',
			// They ask for the name of the app and a contact
			'User-Agent' => 'Mahlzeit/' . $this->apps->getAppVersion(Application::APP_ID) . ' (https://github.com/juliusknorr/mahlzeit)',
		]);
		/** @var mixed $data */
		$data = json_decode($answer ?? '', true);
		$product = is_array($data) && is_array($data['product'] ?? null) ? $data['product'] : [];
		foreach ($fields as $field) {
			$value = $product[$field] ?? null;
			$name = is_string($value) ? trim((string)preg_replace('/\s+/u', ' ', $value)) : '';
			if ($name !== '') {
				return mb_substr($name, 0, 255);
			}
		}
		return null;
	}
}
