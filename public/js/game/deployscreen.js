// The deploy screen of a mod's own, for a mode with <Deploy_Screen>: a Lua script that draws it on every player's page
// and says what was chosen. What is offered, what it costs and who gets it stay with the battle, so a script cannot take
// what the player may not have. The game's own deploy screen makes room, and is back if the script has an error.
import { releaseCanvas } from '../canvasrelease.js';
import { db } from '../gamedata.js';
import { iconUrl } from '../icons.js';
import { craftFacts } from './craftfacts.js';
import { unitTypeOf } from './hangar.js';
import { absent, PageCanvas } from './pagecanvas.js';
import { bookOf, loadNote, saveNote } from './pagenotes.js';
import { loadPageScripts } from './pagescripts.js';
import { moduleName } from './scriptfiles.js';
import { settingReader } from './settingsview.js';
import { openSettings } from './spacemenus.js';
import { toMainMenu } from './transit.js';

// The picture of a type's button, or of the craft of a squadron without one.
const iconOf = type => [type, type && unitTypeOf(type)].map(each => each?.str('Icon_Name').trim()).find(name => name && iconUrl(name));

export class DeployScreen extends PageCanvas {
  static async create(shooter, mode) {
    const script = moduleName(mode.deployScreen),
      screen = new DeployScreen(
        shooter,
        script,
        ...(await loadPageScripts([script])),
        settingReader(mode, shooter.game.setup),
        bookOf(mode, script)
      );
    return screen.runs ? screen : null;
  }

  constructor(shooter, script, fengari, sources, setting = absent, book = script) {
    super(script);
    this.shooter = shooter;
    this.book = book;
    this.setting = setting;
    this.start('Deploy screen', fengari, sources, () => ({ Deploy_Screen: this.object() }));
    this.canvas.className = 'ss-own';
    shooter.deploy.append(this.canvas);
    this.makeRoom();
  }

  get isShown() {
    return this.runs && this.shooter.state === 'deploy' && !this.shooter.deploy.classList.contains('hidden');
  }

  // Keys are for the settings while those lie over it.
  get listens() {
    const settings = this.shooter.setEl;
    return this.isShown && (!settings || settings.classList.contains('hidden'));
  }

  // Whether Enter launches as on the game's own screen when the script had no use for it: not while the script's screen is
  // out of sight, as in a scene. It would not know that a craft it is to launch later has gone.
  get leavesEnter() {
    return !this.runs || this.listens;
  }

  // The frame of the game's own screen gives way while the script runs.
  makeRoom() {
    this.shooter.deploy.classList.toggle('ss-replaced', this.runs);
  }

  stopped() {
    this.makeRoom();
  }

  dispose() {
    releaseCanvas(this.canvas);
  }

  // ---- what the script knows and can do ----

  object() {
    const { shooter } = this;
    return {
      __wrap: true,
      __name: 'Deploy_Screen',
      Get_State: () => this.state(),
      Get_Craft: () => shooter.cands.map((craft, index) => this.craft(craft, index)),
      Get_Value: name => shooter.game.modeDisplay?.values.get(String(name)),
      Get_Record: () => shooter.ownRecord,
      Get_Setting: name => this.setting(name),
      Select: number => this.select(number),
      Launch: () => shooter.launch(),
      Get_Icon: type => iconOf(db.type(String(type))),
      // something the player chose here, for the script of the battle (On_Deploy_Choice)
      Tell: (name, value) => shooter.game.scripts?.modes?.chosen?.(shooter.game.human, String(name), value),
      Save: (name, value) => saveNote(this.book, name, value),
      Load: name => loadNote(this.book, name),
      Quit: () => toMainMenu(),
      Open_Settings: () => openSettings(shooter),
      Retreat: () => shooter.game.setup?.campaign && shooter.game.retreatClicked?.(),
      __missing: absent
    };
  }

  select(number) {
    const { shooter } = this,
      craft = shooter.cands[Math.round(number) - 1] || null;
    if (craft !== shooter.pick) shooter.choose(craft);
  }

  state() {
    const { shooter } = this,
      { score, offers, cands, pick, pad } = shooter,
      { buyer } = offers,
      chosen = cands.indexOf(pick);
    return {
      Time: performance.now() / 1000,
      Side: shooter.sides().ours.join(' + '),
      Selected: chosen < 0 ? undefined : chosen + 1,
      Points: offers.mine ? offers.points : score.points,
      Score: score.points,
      Kills: score.kills,
      Assists: score.assists,
      Deaths: score.deaths,
      Reinforcements: shooter.tickets()?.ours,
      Is_Coming: buyer.isComing,
      Can_Retreat: !!shooter.game.setup?.campaign,
      Has_Pad: pad.active,
      Is_In_Headset: !!shooter.r?.headset,
      Pointer: this.pointer.area || undefined
    };
  }

  craft(craft, index) {
    const { shooter } = this,
      { control, controlRules, offers } = shooter,
      type = craft.type,
      numbers = type && controlRules?.craft.ofType(type),
      facts = type && craftFacts(type, numbers, shooter.world.pilotAbilities),
      { why, left } = craft.isOffer ? offers.check(craft) : {},
      strong = facts?.guns && !facts.weapon && (control.Ion_Shot > 0 && facts.ion ? 'Ion' : control.Linked_Shot > 0 ? 'Linked' : undefined);
    return {
      Number: index + 1,
      Type: type?.name,
      Name: craft.name,
      Role: craft.kind,
      Text: craft.text,
      Notes: craft.notes || [],
      Bars: craft.bars || {},
      Section: shooter.groupOf(craft),
      Icon: iconOf(type),
      Price: craft.price || 0,
      Health: shooter.healthOf(craft),
      Is_Ready: !why,
      Refusal: why || undefined,
      Wait: left || 0,
      Size: numbers?.Squadron ?? facts?.size,
      Speed: facts?.speed,
      Hull: facts?.hull,
      Shield: facts?.shield,
      Weapon: facts?.weapon && { ...facts.weapon, Most: numbers?.Missiles || craft.missiles || facts.weapon.Most },
      Strong_Shot: strong || undefined,
      Abilities: facts?.abilities || []
    };
  }

  // Every frame the screen is up.
  draw(now) {
    if (this.isShown) this.drawWith('Draw_Deploy', now);
  }

  // Without On_Key, Enter and A launch.
  unused(code) {
    if (code === 'Pad_A' && !this.scripts.defines(this.script, 'On_Key')) this.shooter.launch();
  }
}
