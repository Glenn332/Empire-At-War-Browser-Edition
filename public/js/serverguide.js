// The guide to dedicated servers (dedicated-server.html): its download, and the list at the side.
import { followReader, nameHeadings } from './moddocsnav.js';
import { offeredServer, serverSize } from './serveroffer.js';

nameHeadings();
followReader(document.querySelector('nav'));

const server = await offeredServer(),
  download = document.getElementById('download');
if (server) {
  download.querySelector('a').href = server.url;
  download.querySelector('span').textContent = `${serverSize(server)}, for Windows, Linux and macOS. Build ${server.build}.`;
  download.hidden = false;
} else document.getElementById('noDownload').hidden = false;
