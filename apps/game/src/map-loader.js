let loading;

async function download(file) {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${file}`);
  if (!response.ok) throw new Error(`${file}: ${response.status}`);
  return response;
}

function measure(bytes) {
  const worker = new Worker(new URL('./map-worker.js', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.addEventListener('message', ({ data }) => resolve(data));
    worker.addEventListener('error', () => reject(new Error('creeks.png could not be read')));
    worker.postMessage(bytes, [bytes.buffer]);
  }).finally(() => worker.terminate());
}

/** What createWorld needs. entry.js calls this first, so the map is on its way while the rest of the game still downloads. */
export function loadMap() {
  loading ??= Promise.all([
    download('creeks.json').then(response => response.json()),
    download('creeks.png').then(async response => measure(new Uint8Array(await response.arrayBuffer()))),
  ]);
  return loading;
}
