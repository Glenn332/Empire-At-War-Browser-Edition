// Chat between the players of a space battle flown by people (spacenet.js), for a mode whose <Flight_Keys> have a key for
// it. The host hands every line out: to all, or for a line to the team to the pages of its side.
import { CHAT_MAX } from './netgame.js';
import { CHAT_BURST, CHAT_RATE, rateGate } from '../net.js';

const cut = text => String(text || '').trim().slice(0, CHAT_MAX);

export class BattleChat {
  constructor(net) {
    this.net = net;
    this.mayTalk = rateGate(CHAT_BURST, CHAT_RATE);
  }

  // A line this page's player typed (main.js openChat).
  say(text, toTeam) {
    const line = cut(text),
      { net } = this;
    if (!line) return;
    if (net.role === 'host') this.handOut(null, line, !!toTeam);
    else net.session.send(0, { k: 'ss-chat', x: line, t: toTeam ? 1 : 0 });
  }

  // On the host: a line from another page.
  receive(peer, message) {
    const line = cut(message.x);
    if (line && this.mayTalk(peer)) this.handOut(peer, line, !!message.t);
  }

  handOut(peer, line, toTeam) {
    const { net } = this,
      { human } = net.game,
      speaker = peer === null ? human : net.playerOf(peer),
      name = peer === null ? human.name : net.peerName(peer);
    for (const other of net.peers) {
      if (toTeam && net.playerOf(other).team !== speaker.team) continue;
      net.session.send(other, { k: 'ss-chat', n: name, i: speaker.id, x: line, t: toTeam ? 1 : 0, o: other === peer ? 1 : 0 });
    }
    if (!toTeam || human.team === speaker.team) this.show(speaker, name, line, toTeam, peer === null);
  }

  // On a page that joined: a line the host handed out.
  hear(message) {
    const line = cut(message.x),
      speaker = this.net.world.players.find(player => player.id === message.i);
    if (line && speaker) this.show(speaker, cut(message.n) || speaker.name, line, !!message.t, !!message.o);
  }

  show({ team, color }, name, line, toTeam, isOwn) {
    this.net.game.chatLine({ name, team, color }, line, toTeam, isOwn);
  }
}
