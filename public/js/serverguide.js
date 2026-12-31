// The guide to dedicated servers (dedicated-server.html): its download, and the list at the side.
import { followReader, nameHeadings } from './moddocsnav.js';
import { offeredServer, serverSize } from './serveroffer.js';

nameHeadings();
followReader(document.querySelector('nav'));

// A link to a game's options opens them, also when it is followed a second time.
function openLinked() {
  const fold = location.hash && document.getElementById(location.hash.slice(1))?.closest('details');
  if (!fold) return;
  fold.open = true;
  fold.scrollIntoView();
}
addEventListener('hashchange', openLinked);
document.addEventListener('click', ({ target }) => target.closest?.('a[href^="#"]')?.hash === location.hash && openLinked());
openLinked();

const server = await offeredServer(),
  download = document.getElementById('download');
if (server) {
  download.querySelector('a').href = server.url;
  download.querySelector('span').textContent = `${serverSize(server)}, for Windows, Linux and macOS. Build ${server.build}.`;
  download.hidden = false;
} else document.getElementById('noDownload').hidden = false;
