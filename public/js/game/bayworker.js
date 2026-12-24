import { prepareBay } from './bayplacement.js';

self.onmessage = event => {
  const { id, request } = event.data;
  try {
    const result = prepareBay(request);
    const buffers = [];
    for (const cut of result?.cuts || []) if (cut) buffers.push(cut.indices.buffer, cut.added.buffer);
    self.postMessage({ id, result }, buffers);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
