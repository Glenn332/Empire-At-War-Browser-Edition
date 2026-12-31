// Makes one picture after another at another size (sharperpictures.js) off the page's own thread.
import { sharperPicture } from './sharperpictures.js';

self.onmessage = ({ data: { id, picture } }) => {
  let blocks = null;
  try {
    blocks = sharperPicture(picture);
  } catch (error) {
    console.warn('picture of the ground:', error.message);
  }
  self.postMessage({ id, blocks }, blocks ? [...new Set(blocks.map(one => one.buffer))] : []);
};
