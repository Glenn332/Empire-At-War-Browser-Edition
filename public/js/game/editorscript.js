// The Lua objects a mode with Edits_Battle finds besides Mode, HUD and Screen: Teams, Battlefield, Object_Types and
// Object_Values. They hand the script's calls to the battle editor (battleeditor.js). Teams are numbered from 1.
import { db } from '../gamedata.js';
import { findObjects, factionsOf, labelOf, objectCatalogue } from './objectcatalogue.js';
import { fieldsOf, findObject, linksOf, looksNumeric, objectKey, objectOf } from './objectvalues.js';

const FIND_LIMIT = 250;
const DEGREES = 180 / Math.PI;
const factionLabel = name => db.t(db.faction(name)?.str('Text_ID')) || name;

export function editorObjects(scripts, inst, finish) {
  const editor = () => {
    const found = scripts.game.editor;
    if (!found) throw new Error('this function needs a mode with Edits_Battle');
    return found;
  };
  const world = () => editor().world;
  const slot = team => {
    const index = Math.floor(+team) - 1;
    if (!(index >= 0 && index < world().teamCount)) throw new Error('there is no team ' + team);
    return index;
  };
  const listed = team => (team >= 0 ? team + 1 : undefined);
  const thing = object => object?.__prop || object?.__entity || null;
  const living = object => {
    const found = thing(object);
    return found && world().objectAlive(found) ? found : null;
  };
  const wrap = entity => scripts.modes.object(entity);
  const typeOf = what => what?.__type || (thing(what) ? world().objectType(thing(what)) : db.type(String(what ?? ''))) || null;
  const keyed = key => objectOf(String(key)) || null;
  const object = (name, functions) => ({ __wrap: true, __name: name, ...functions, __missing: scripts.absent(name) });
  // a change that takes a while hands its result to a function of the script
  const later = (done, job) => void editor().queue(job, result => done && finish(inst, done, result ? wrap(result) : undefined));

  const Teams = object('Teams', {
    Get_Count: () => world().teamCount,
    Is_In_Battle: team => editor().active.has(slot(team)),
    Set_In_Battle: (team, on) => editor().setInBattle(slot(team), !!on),
    Get_Number: team => editor().numbers.get(slot(team)),
    Set_Number: (team, number) => void editor().numbers.set(slot(team), Math.floor(+number)),
    Get_Faction: team => world().teamInfo(slot(team)).faction,
    Get_Faction_Label: team => factionLabel(world().teamInfo(slot(team)).faction),
    Get_Color: team => world().teamInfo(slot(team)).color,
    Set_Color: (team, color) => {
      if (/^#[0-9a-f]{6}$/i.test(color || '')) world().setColor(slot(team), color);
    },
    Count_Units: team => world().count(slot(team)),
    Get_Units: team => {
      const index = slot(team);
      return world().everything().filter(entity => world().teamOfEntity(entity) === index).map(wrap);
    },
    Remove_Units: team => world().clearTeam(slot(team)),
    Has_Commander: team => editor().commanders.has(slot(team)),
    Set_Commander: (team, on) => editor().setCommander(slot(team), !!on),
    Is_Engaging: team => !editor().calm.has(slot(team)),
    Set_Engaging: (team, on) => editor().setCalm(slot(team), !on),
    Is_Invulnerable: team => editor().shielded.has(slot(team)),
    Set_Invulnerable: (team, on) => editor().setInvulnerable(slot(team), !!on),
    Get_Played: () => (editor().playing() ? listed(world().controlled()) : undefined),
    Play: team => editor().play(slot(team)),
    Stop_Playing: () => editor().stopPlaying()
  });

  const Battlefield = object('Battlefield', {
    Spawn: (what, team, where, facing, era, done) => {
      const type = typeOf(what),
        at = scripts.at(where);
      if (!type || !at) throw new Error('Battlefield.Spawn needs a type and a position');
      const index = team === undefined ? -1 : slot(team);
      later(done, () => editor().spawn(type, index, at.x, at.y, (+facing || 0) / DEGREES, era ?? null));
    },
    // placed(positions, facing, shift) is called for each click and returns true to go on placing
    Start_Placing: (what, count, placed) => {
      const type = typeOf(what);
      if (!type || !placed) throw new Error('Battlefield.Start_Placing needs a type and a function');
      editor().startPlacing(type, Math.min(50, Math.max(1, Math.floor(+count || 1))), (spots, facing, shift) =>
        finish(inst, placed, spots.map(spot => scripts.pos(spot.x, spot.y)), facing * DEGREES, shift)
      );
    },
    Stop_Placing: () => editor().stopPlacing(),
    Is_Placing: () => !!editor().placing,
    // the object follows the pointer until a click; ended(kept) tells whether it was put down or put back
    Start_Moving: (what, ended) => {
      const ref = living(what);
      if (ref) editor().startMove(ref, kept => ended && finish(inst, ended, kept));
    },
    Turn: (what, degrees) => {
      const ref = living(what);
      if (ref) void editor().turn(ref, (+degrees || 0) / DEGREES);
    },
    Remove: what => {
      const ref = living(what);
      if (ref) editor().remove(ref);
    },
    Destroy: what => {
      const ref = living(what);
      if (ref) world().destroy(ref);
    },
    Heal: (what, done) => {
      const ref = living(what);
      if (ref) later(done, () => editor().replace(ref, () => world().heal(ref)));
    },
    Give: (what, team, done) => {
      const ref = living(what),
        index = slot(team);
      if (ref) later(done, () => editor().replace(ref, () => world().giveTo(ref, index)));
    },
    Scale: (what, key, kind, ratio) => {
      const ref = living(what),
        type = keyed(key);
      if (ref && type && +ratio > 0 && Number.isFinite(+ratio)) world().scaleVitals(ref, type, /^shield$/i.test(kind) ? 'shield' : 'health', +ratio);
    },
    Look_At: what => {
      const ref = living(what),
        at = ref ? world().objectPose(ref) : scripts.at(what);
      if (at) world().focus(at.x, at.y);
    },
    Is_Standing: what => !!living(what),
    Get_Team: what => (thing(what)?.grp ? undefined : listed(world().teamOfEntity(thing(what)))),
    Get_Label: what => {
      const type = typeOf(what);
      return type ? labelOf(type) : undefined;
    },
    Get_Type_Name: what => typeOf(what)?.name,
    Get_Facing: what => {
      const ref = living(what);
      return ref ? (world().objectPose(ref)?.turn || 0) * DEGREES : 0;
    },
    Get_Era: what => thing(what)?.unitEra ?? undefined,
    Get_Selected: () => world().selection().map(wrap),
    Select: (objects, add) => scripts.game.editor.game.ui.select([].concat(objects ?? []).map(thing).filter(Boolean), !!add),
    Get_Placed: () => editor().fixtures().map(({ entity, row }) => ({ Object: wrap(entity), Label: row.label, Is_Prop: row.group === 'prop' })),
    Has_Fog: () => editor().fogWanted,
    Set_Fog: on => editor().setFog(!!on),
    Has_Carrier_Launches: () => !!editor().game.world.carrierFighters,
    Set_Carrier_Launches: on => void (editor().game.world.carrierFighters = !!on),
    Is_Paused: () => !!editor().game.paused,
    Toggle_Pause: () => void editor().game.togglePause(),
    Get_Speed: () => editor().game.speed,
    Set_Speed: speed => {
      if (+speed >= 0.25 && +speed <= 4) editor().game.setSpeed(+speed);
    }
  });

  const query = options => ({ groups: options?.Groups, faction: options?.Faction, search: options?.Search, singles: options?.Singles === true });
  const Object_Types = object('Object_Types', {
    // the types that fit, by name; Total tells how many there are beyond the limit
    Find: options => {
      const rows = findObjects(world().mode, query(options)),
        limit = Math.min(FIND_LIMIT, Math.max(1, +options?.Limit || FIND_LIMIT));
      return {
        Total: rows.length,
        Types: rows.slice(0, limit).map(row => ({ Name: row.name, Label: row.label, Group: row.group, Icon: row.icon, Factions: row.factions.map(factionLabel).join(', ') }))
      };
    },
    Get_Factions: options => factionsOf(findObjects(world().mode, query(options))).map(({ name, label }) => ({ Name: name, Label: label })),
    Get_Group: what => objectCatalogue(world().mode, { singles: true }).find(row => row.type === typeOf(what))?.group
  });

  const summary = found => ({ Key: objectKey(found), Name: found.name, Label: labelOf(found), Tag: found.tag, Icon: found.str('Icon_Name') });
  const Object_Values = object('Object_Values', {
    Get_Game_Name: () => editor().values.contentLabel,
    Get_Key: what => {
      const found = typeOf(what) || findObject(String(what ?? ''));
      return found ? objectKey(found) : undefined;
    },
    Get: key => (keyed(key) ? summary(keyed(key)) : undefined),
    Find: (search, limit) => {
      const words = String(search || '').toLowerCase(),
        most = Math.min(FIND_LIMIT, +limit || FIND_LIMIT),
        found = [];
      if (words)
        for (const group of [db.types, db.hardpoints])
          for (const each of group.values()) {
            if (found.length >= most) return found;
            if (each.name.toLowerCase().includes(words) || labelOf(each).toLowerCase().includes(words)) found.push(summary(each));
          }
      return found;
    },
    Get_Changed: () => editor().values.changedObjects().map(summary),
    Get_Fields: key => {
      const found = keyed(key),
        { values } = editor();
      if (!found) return [];
      return fieldsOf(found).map(([field, text]) => {
        const changed = values.changed(found, field);
        return { Field: field, Value: String(text), Numeric: looksNumeric(text), Changed: changed, ...(changed ? { Original: String(values.original(found, field) ?? '') } : {}) };
      });
    },
    Get_Links: key => (keyed(key) ? linksOf(keyed(key)).map(summary) : []),
    Set: (key, field, value) => {
      if (keyed(key)) editor().values.set(keyed(key), String(field), String(value));
    },
    Reset: (key, field) => {
      const found = keyed(key);
      if (!found) return;
      if (field === undefined) editor().values.resetObject(found);
      else editor().values.reset(found, String(field));
    },
    Reset_All: () => editor().values.resetAll(),
    Get_Units: key => (keyed(key) ? world().unitsOfType(keyed(key)).map(wrap) : []),
    // saves the changes as an XML file; only while the player clicks, so a script cannot send files on its own
    Save_File: name => {
      if (!navigator.userActivation?.isActive) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([editor().values.exportXml()], { type: 'text/xml' }));
      link.download = String(name || 'changed-values').replace(/[^\w-]+/g, '-').replace(/-?xml$/i, '') + '.xml';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
  });
  return { Teams, Battlefield, Object_Types, Object_Values };
}
