/*!
 * SPDX-FileCopyrightText: 2027 Julius Knorr
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import file from 'zxing-wasm/reader/zxing_reader.wasm?url'

/** A pack has to be out of the picture this long before it counts again. Shorter, and a shaky hand counts twice. */
const PAUSE = 1500
const INTERVAL = 80

/** Has to be on the device for scanning without a connection */
export function scannerFile(): string {
	return new URL(file, location.href).href
}

/**
 * Reports every code once as long as it stays in the picture
 *
 * @param report called with the code of each picture, undefined for none
 */
export function onlyNew(report: (code: string) => void): (code: string | undefined, now: number) => void {
	// All of them: with two packs in the picture the camera finds one, then the other
	const seen = new Map<string, number>()
	return (code, now) => {
		if (code === undefined) {
			return
		}
		const last = seen.get(code)
		seen.set(code, now)
		if (last === undefined || now - last > PAUSE) {
			report(code)
		}
	}
}

/**
 * Starts the camera and reads the barcodes of groceries. Rejects if there is no camera or it is not allowed.
 *
 * iPhones have no scanner of their own for web pages, so everybody gets the same one.
 *
 * @param video shows the camera
 * @param report called once per pack
 * @param signal stops the camera
 */
export async function startScanner(video: HTMLVideoElement, report: (code: string) => void, signal: AbortSignal) {
	// Is missing without https
	if (!navigator.mediaDevices) {
		throw new Error('No camera')
	}
	const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } })
	const stop = () => stream.getTracks().forEach((track) => track.stop())
	if (signal.aborted) {
		stop()
		return
	}
	signal.addEventListener('abort', stop)
	try {
		video.srcObject = stream
		await Promise.all([
			video.play(),
			prepareZXingModule({ overrides: { locateFile: scannerFile }, fireImmediately: true }),
		])
	} catch (error) {
		stop()
		throw error
	}

	const canvas = document.createElement('canvas')
	const context = canvas.getContext('2d', { willReadFrequently: true })!
	const see = onlyNew(report)
	async function look() {
		if (signal.aborted) {
			return
		}
		// Turning the phone changes the size
		canvas.width = video.videoWidth
		canvas.height = video.videoHeight
		if (canvas.width > 0) {
			context.drawImage(video, 0, 0)
			const [found] = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), { formats: ['EAN13', 'EAN8', 'UPCA'], maxNumberOfSymbols: 1 })
				// One bad picture must not end the scanning
				.catch(() => [])
			if (!signal.aborted) {
				see(found?.isValid ? found.text : undefined, performance.now())
			}
		}
		setTimeout(look, INTERVAL)
	}
	look()
}
