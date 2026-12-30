// Direct links between the server and its players. The game's connection (public/js/net.js) offers one wherever there is
// an RTCPeerConnection, which Node does not have by itself. Without the library, or without a way through, the players
// stay on the lobby's relay.
import { unpackSystemPart } from './systemparts.mjs';

const LIBRARY = 'node-datachannel/polyfill';

// All players share the one port, so it is all a firewall has to let through.
const onPort = port => (port ? { enableIceUdpMux: true, portRangeBegin: port, portRangeEnd: port } : {});

// The library throws where a page's channel stays quiet: sending to a player who is just leaving. The link is over then,
// which its close tells the game.
function sendOrClose(channel) {
  const send = channel.send.bind(channel);
  channel.send = data => {
    try {
      send(data);
    } catch {
      channel.close();
    }
  };
  return channel;
}

// The address behind a player's link: only a direct one shows it.
export function addressOf(link) {
  const address = link?.mode === 'direct' ? link.pc?.selectedCandidatePair?.()?.remote?.address : null;
  return address ? address.replace(/^::ffff:/i, '') : undefined;
}

// Says what went wrong when there can be no direct links, and nothing otherwise.
export async function openDirectLinks({ port, library = LIBRARY }) {
  let RTCPeerConnection;
  try {
    unpackSystemPart();
    ({ RTCPeerConnection } = await import(library));
  } catch (error) {
    return error.message.split('\n')[0];
  }
  const settings = onPort(port);
  globalThis.RTCPeerConnection = class extends RTCPeerConnection {
    constructor(configuration) {
      super({ ...configuration, ...settings });
    }

    createDataChannel(...values) {
      return sendOrClose(super.createDataChannel(...values));
    }
  };
  return null;
}
