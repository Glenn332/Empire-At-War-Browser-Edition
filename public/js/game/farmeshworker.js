// Makes far ships' simpler hulls (farmesh.js) without holding up the page.
import { farIndex } from './farmesh.js';

self.onmessage = e => {
  const { id, pos, index, size } = e.data,
    out = farIndex(pos, index, size);
  postMessage({ id, index: out }, out ? [out.buffer] : []);
};
