// Who may not come in again, kept with the server's other files (dataFolder). A player is known by the lobby's mark for
// their address, and by the address itself while their link is a direct one. A name says nothing: anyone can change it.
const BANS_KEY = 'dedicated.bans';

const isSame = (one, other) => (!!one.mark && one.mark === other.mark) || (!!one.address && one.address === other.address);

export class BanList {
  constructor(storage) {
    this.storage = storage;
    this.entries = JSON.parse(storage.getItem(BANS_KEY) || '[]');
  }

  has(player) {
    return this.entries.some(entry => isSame(entry, player));
  }

  // Returns whether there is anything to know this player by.
  add({ name, mark, address }) {
    if (!mark && !address) return false;
    this.entries.push({ name, mark, address, since: new Date().toISOString().slice(0, 10) });
    this.keep();
    return true;
  }

  remove(number) {
    const [removed] = Number.isInteger(number) && number > 0 ? this.entries.splice(number - 1, 1) : [];
    if (removed) this.keep();
    return removed ?? null;
  }

  keep() {
    this.storage.setItem(BANS_KEY, JSON.stringify(this.entries));
  }
}
