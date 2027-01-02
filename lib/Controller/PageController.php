<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Mahlzeit\Controller;

use OCA\Mahlzeit\AppInfo\Application;
use OCA\Theming\Controller\ThemingController;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\FrontpageRoute;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\NoCSRFRequired;
use OCP\AppFramework\Http\Attribute\OpenAPI;
use OCP\AppFramework\Http\Attribute\PublicPage;
use OCP\AppFramework\Http\ContentSecurityPolicy;
use OCP\AppFramework\Http\DataDisplayResponse;
use OCP\AppFramework\Http\FeaturePolicy;
use OCP\AppFramework\Http\JSONResponse;
use OCP\AppFramework\Http\TemplateResponse;
use OCP\IRequest;
use OCP\Server;
use OCP\Util;

#[OpenAPI(scope: OpenAPI::SCOPE_IGNORE)]
class PageController extends Controller {
	public function __construct(IRequest $request) {
		parent::__construct(Application::APP_ID, $request);
	}

	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/')]
	// The views, see src/router.ts
	#[FrontpageRoute(verb: 'GET', url: '/{view}', requirements: ['view' => 'week|list|dishes|pantry'], postfix: 'view')]
	public function index(): TemplateResponse {
		Util::addScript(Application::APP_ID, Application::APP_ID . '-main');
		Util::addStyle(Application::APP_ID, Application::APP_ID . '-main');
		$response = new TemplateResponse(Application::APP_ID, 'index');
		$policy = new ContentSecurityPolicy();
		$policy->addAllowedWorkerSrcDomain("'self'");
		// The barcode scanner (src/scanner.ts)
		$policy->allowEvalWasm();
		$response->setContentSecurityPolicy($policy);
		$camera = new FeaturePolicy();
		$camera->addAllowedCameraDomain("'self'");
		$response->setFeaturePolicy($camera);
		return $response;
	}

	/**
	 * What the theming app says about this app, plus sharing. Taken from there and not copied, because phones
	 * see another app when the start address changes. src/share.ts links it and reads the parameters.
	 */
	#[PublicPage]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/manifest')]
	public function manifest(): JSONResponse {
		$response = Server::get(ThemingController::class)->getManifest(Application::APP_ID);
		$manifest = $response->getData();
		if (isset($manifest['start_url'])) {
			$response->setData([...$manifest, 'share_target' => [
				'action' => $manifest['start_url'],
				'method' => 'GET',
				'enctype' => 'application/x-www-form-urlencoded',
				'params' => ['title' => 'title', 'text' => 'text', 'url' => 'url'],
			]]);
		}
		return $response;
	}

	/** Served next to the page, because a service worker only controls the folder it comes from. */
	#[NoAdminRequired]
	#[NoCSRFRequired]
	#[FrontpageRoute(verb: 'GET', url: '/service-worker.js')]
	public function serviceWorker(): DataDisplayResponse {
		$script = (string)file_get_contents(__DIR__ . '/../../resources/service-worker.js');
		$response = new DataDisplayResponse($script, headers: [
			'Content-Type' => 'application/javascript; charset=utf-8',
			'Cache-Control' => 'no-cache',
		]);
		$response->setContentSecurityPolicy(new ContentSecurityPolicy());
		return $response;
	}
}
