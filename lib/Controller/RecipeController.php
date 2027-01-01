<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Controller;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Mahlzeit\Service\RecipePage;
use OCA\Mahlzeit\Service\RecipeParser;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\ApiRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\DataResponse;
use OCP\AppFramework\OCS\OCSBadRequestException;
use OCP\AppFramework\OCS\OCSException;
use OCP\AppFramework\OCS\OCSNotFoundException;
use OCP\AppFramework\OCSController;
use OCP\IRequest;

class RecipeController extends OCSController {
	public function __construct(
		IRequest $request,
		private RecipePage $page,
		private RecipeParser $parser,
	) {
		parent::__construct(Application::APP_ID, $request);
	}

	/**
	 * Read title and ingredients from a recipe page
	 *
	 * @param string $url Address of the page, http or https
	 * @return DataResponse<200, array{title: string, ingredients: list<string>, servings: string, url: string}, array{}>
	 * @throws OCSBadRequestException Not a web address
	 * @throws OCSNotFoundException The page could not be loaded
	 * @throws OCSException 422, the page has no recipe data
	 */
	#[NoAdminRequired]
	#[UserRateLimit(limit: 20, period: 300)]
	#[ApiRoute(verb: 'POST', url: '/api/v1/recipe')]
	public function import(string $url): DataResponse {
		$url = trim($url);
		if (!RecipePage::isWebAddress($url)) {
			throw new OCSBadRequestException('Not a web address');
		}
		$html = $this->page->load($url);
		if ($html === null) {
			throw new OCSNotFoundException('The page could not be loaded');
		}
		$recipe = $this->parser->parse($html);
		if ($recipe === null) {
			throw new OCSException('The page has no recipe data', Http::STATUS_UNPROCESSABLE_ENTITY);
		}
		return new DataResponse([...$recipe, 'url' => $url]);
	}
}
