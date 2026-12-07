// Every sf* field a Starfighter battle puts on a ship or a squadron: what it is (one with no words is part of the one
// before it), and whether the host sends it to joined pages (a squadron's own are never sent: only ships' are). A new
// one goes here: the host sends only these, and tools/test-sf-net-wire.mjs fails for one that is set and not here.
const SENT = true,
  HERE = false;

export const SHIP_MARKS = {
  // What a ship is in the battle.
  sfRole: [SENT, "its place in its fleet: 'flagship', 'capital', 'frigate', 'escort', 'raider', 'hangar', 'convoy' (a Deep Strike transport) or 'station' (a Deep Strike Starbase)"],
  sfCruiser: [SENT, "one of the cruisers screening a Deep Strike target, or one of a convoy's escorts"],
  sfTransport: [SENT, "one of a Deep Strike convoy's transports"],
  sfRear: [SENT, 'a transport at the back of its convoy (open to attack a phase before the others)'],
  sfRoamer: [SENT, 'a Fleet Battle corvette that roams the battle, not a lane ship'],
  sfReinforcement: [SENT, "a warship that jumps in for the defenders' win in a Starbase Deep Strike's ending"],
  sfSetPiece: [SENT, 'a Fleet Battle lane ship: weapons fire cannot destroy it, only a scene or the ending'],
  sfStation: [SENT, 'where a fleet ship was placed and the heading it was given (its home), for every ship the mode spawns'],
  sfFace: [SENT, 'the heading a Deep Strike cruiser turns to so that its guns bear on the fighters near it'],
  sfSince: [SENT, 'when a Fleet Battle lane ship came in (it is not relieved too soon after)'],
  // How it can be hurt.
  sfHullFloor: [SENT, 'the share of its hull that weapons cannot take it below'],
  sfNoHp: [SENT, 'its hull takes every hit: its hardpoints are not there to be shot'],
  sfInvincible: [SENT, 'nothing hurts it'],
  sfSystems: [SENT, "a Deep Strike target's key systems: its shield generators and engines, or a Starbase's fighter bays and shield generators"],
  sfIonOnly: [SENT, "a craft's only guns are ion cannons, worked out when first asked (starfighterdefs.js)"],
  sfIonAt: [SENT, 'when ion fire last caught a craft, and until when it cannot be ioned again (sfIonSafe)'],
  sfIonSafe: [SENT],
  sfSelfHealed: [SENT, 'how much hull a Hero has healed on itself (at most half its hull)'],
  sfRepairing: [SENT, "a pilot's craft out of combat by its side's Hangar ship (Flash Action), being repaired and re-armed (the HUD says so)"],
  // Scenes and endings.
  sfCrippled: [SENT, 'a Fleet Battle ship that lost a scene and jumps out burning, and when its next fire is due'],
  sfDoom: [SENT, 'a ship breaking up: when it goes up, how long it burns, its next blast, and how it sinks and rolls'],
  sfFocus: [SENT, 'a Fleet Battle focus-fire corvette (worth tickets to the enemy)'],
  sfFocusFoe: [SENT, 'the ship it turns its heavy guns on in a Fleet Battle scene'],
  sfScuttled: [SENT, "destroyed by a Fleet Battle scene or ending, not by anyone's fire"],
  sfEndAt: [SENT, 'when the ending blows it up or jumps it out'],
  sfWreckNext: [SENT, "when its wreck's next explosion is due in the ending"],
  // Fighters, and their squadrons (a squadron of one craft is that craft).
  sfEventBomber: [SENT, "one of a strike's bombers"],
  sfStrikeWeight: [SENT, "how much harder (or softer) it hits ships, so that every faction's strikes land about as hard"],
  sfLoad: [SENT, "its share of a Deep Strike strike's work, and how much a torpedo uses (sfLoadHit)"],
  sfLoadHit: [SENT],
  sfLed: [SENT, 'it led its squadron when it was lost (an AI pilot dies with it)'],
  sfLaserProj: [SENT, 'the laser an ion-only craft fires as its main guns, worked out when first asked'],
  sfGunCd: [SENT, 'how long until an AI craft whose guns are hardpoints fires again'],
  sfAiBomber: [SENT, "an AI wave squadron: whether it is bombers, and its side's team (sfAiTeam)"],
  sfAiTeam: [SENT],
  sfPlayerOwner: [SENT, 'the id of the player whose squadron it is'],
  sfDuty: [SENT, "the commander's use of it: in Deep Strike whether it holds or roams, and the ship it is posted to (sfPost); its part of a Fleet Battle (sfSector); the last order given (sfGoal)"],
  sfPost: [SENT],
  sfSector: [SENT],
  sfGoal: [SENT],
  sfStrike: [SENT, 'the strike squadron it is sent after or guards'],
  sfLeash: [SENT, 'the place it stays near, and how far from it it may go ({ x, y, z, r }; none: it roams)'],
  sfPairs: [SENT, 'its craft in wingman pairs, and the craft that was worked out for (sfPairKey)'],
  sfPairKey: [SENT],
  sfSeek: [SENT, 'the enemy craft it goes looking for with nothing else to do, and when it looks again (sfSeekUntil)'],
  sfSeekUntil: [SENT],
  // The host's own: not sent. How it steers its set pieces, and who has hit what (it works out the assists).
  sfLane: [HERE, "a Fleet Battle ship's lane, and its class slot in the fleet (sfSlot)"],
  sfSlot: [HERE],
  sfFlight: [HERE, 'how a set piece flies: a Fleet Battle lane or corvette run, or its place on a Deep Strike course'],
  sfWingLead: [HERE, 'the corvette it follows'],
  sfHz: [HERE, "its hull's half height and middle height (sfZ0), a Fleet Battle ship's climb (sfVz), and a fleet ship's eased turn (sfYaw)"],
  sfZ0: [HERE],
  sfVz: [HERE],
  sfYaw: [HERE],
  sfHitBy: [HERE, 'the human players who have hit it, and when'],
  sfHpClaims: [HERE, "which squadron is attacking each of its hardpoints (fotgflightai.js), and a squadron's own (sfStrikeHp)"],
  sfStrikeHp: [HERE],
  // Each page's own: not sent.
  sfPiloted: [HERE, "a craft a person has flown (its loss is a pilot's death)"],
  sfAlt: [HERE, "its alternate fire: 'linked', 'ion', or null for torpedoes or missiles, worked out when first asked (sfaltfire.js)"],
  sfGun: [HERE, "an AI craft's hardpoint guns as one linked gun, made when it first fires"],
  sfStrayCap: [HERE, "a ship's cap on its anti-ship guns' stray hits on craft, per shot and craft type, worked out when first asked (sfshipguns.js)"]
};

export const marksSent = sent => Object.keys(SHIP_MARKS).filter(k => SHIP_MARKS[k][0] === sent);
