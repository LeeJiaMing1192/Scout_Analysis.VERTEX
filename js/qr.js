// QR codes on the phone: drawing one, and reading them with the camera.
// Both work with no signal: the libraries are in vendor/ and cached by the
// service worker, never loaded from the internet.
//
// Reading: phones with a built-in barcode reader (Android Chrome) use it;
// others (iPhone) use jsQR, loaded only when the camera opens.

import qrcode from '../vendor/qrcode-generator-2.0.4.mjs';

// Text → an <svg>, dark on white with the quiet margin scanners need.
// Our codes use only QR "alphanumeric" characters, so that mode packs more in.
export function qrSvg(text) {
  const qr = qrcode(0, 'M'); // 0 = the smallest size that fits; M = medium error correction
  const alnum = /^[0-9A-Z $%*+\-./:]*$/.test(text);
  qr.addData(text, alnum ? 'Alphanumeric' : 'Byte');
  qr.make();
  const holder = document.createElement('div');
  holder.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true });
  const svg = holder.firstElementChild;
  svg.setAttribute('role', 'img');
  svg.setAttribute('shape-rendering', 'crispEdges');
  return svg;
}

let jsQRLoading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsQRLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jsqr-1.4.0.js';
    s.onload = () => resolve(window.jsQR);
    s.onerror = () => { jsQRLoading = null; reject(new Error('Couldn’t open the QR reader. Close and reopen the app, then try again.')); };
    document.head.append(s);
  });
  return jsQRLoading;
}

// Open the back camera in <video> and call onText(text) for each code read.
// (A code in view is reported again and again; the caller skips repeats.)
// Returns stop().
export async function startScanner(video, onText) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
  });
  video.srcObject = stream;
  video.setAttribute('playsinline', ''); // iPhone: play in the page, not full screen
  video.muted = true;
  await video.play();

  let detector = null;
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch { detector = null; }
  }
  const jsQR = detector ? null : await loadJsQR();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  let running = true;
  let busy = false;
  const timer = setInterval(async () => {
    if (!running || busy || video.readyState < 2) return;
    busy = true;
    try {
      if (detector) {
        for (const code of await detector.detect(video)) onText(code.rawValue);
      } else {
        // A centred square, scaled down: quicker on older phones.
        const side = Math.min(video.videoWidth, video.videoHeight);
        const size = Math.min(side, 720);
        canvas.width = size;
        canvas.height = size;
        ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
        const found = jsQR(ctx.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' });
        if (found?.data) onText(found.data);
      }
    } catch { /* a frame that couldn't be read: try the next */ }
    busy = false;
  }, 150);

  return function stop() {
    running = false;
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
}

// A camera error in plain words.
export function cameraProblem(err) {
  const what = `${err?.name ?? ''} ${err?.message ?? ''}`;
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser can’t use the camera here. Open the app from your home screen (or over https), or use a file instead.';
  if (/NotAllowed|Permission/i.test(what)) return 'The camera is blocked. Allow it for this app in your browser settings, then try again.';
  if (/NotFound|Overconstrained/i.test(what)) return 'This phone has no camera the app can use. Use a file instead.';
  if (/NotReadable|TrackStart/i.test(what)) return 'Another app is using the camera. Close it, then try again.';
  return 'The camera didn’t start. Close other apps using it, then try again.';
}
