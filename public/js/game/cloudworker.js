// Makes one of the pictures of the clouds (cloudshapes.js) off the page's own thread.
import { CLOUD_PICTURES } from './cloudshapes.js';

self.onmessage = ({ data: { name, options } }) => {
  const data = CLOUD_PICTURES[name](options);
  self.postMessage(data, [data.buffer]);
};
