<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Website for RecipePageTest, run with php -S
$path = (string)parse_url((string)$_SERVER['REQUEST_URI'], PHP_URL_PATH);
file_put_contents((string)getenv('HITS'), $path . "\n", FILE_APPEND);
if (preg_match('~^/redirect/(\d+)$~', $path, $match) === 1) {
	http_response_code(302);
	header('Location: ' . ($match[1] === '0' ? '/page' : '/redirect/' . ((int)$match[1] - 1)));
	echo 'redirect body';
} elseif ($path === '/file') {
	http_response_code(302);
	header('Location: file:///etc/hostname');
} elseif ($path === '/page') {
	header('Set-Cookie: a=b');
	echo 'page';
} elseif ($path === '/request') {
	echo json_encode(array_change_key_case(getallheaders()));
} elseif ($path === '/missing') {
	http_response_code(404);
	echo 'secret of the page';
} elseif ($path === '/big') {
	// No length announced, 50 MB in total
	for ($i = 0; $i < 50 && connection_status() === CONNECTION_NORMAL; $i++) {
		echo str_repeat('x', 1024 * 1024);
		flush();
		file_put_contents((string)getenv('HITS'), "sent\n", FILE_APPEND);
	}
} elseif ($path === '/bomb') {
	header('Content-Encoding: gzip');
	echo gzencode(str_repeat('x', 50 * 1024 * 1024));
} elseif ($path === '/slow') {
	for ($i = 0; $i < 20; $i++) {
		echo 'x';
		flush();
		sleep(1);
	}
}
