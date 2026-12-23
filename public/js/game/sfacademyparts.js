// Flight Academy's parts, in the order they are taken: what the menu, the loading screen and the end screen call each
// one, and how its battle is set up (sfacademy.js). Their lessons are in sfacademylessons.js, under the same ids.
//
// To add a part: a row here and its lessons there. The menu, the end screen's cards, the loading screen, the
// `?part=<id>` link and tools/test-academy-parts.mjs all take it from these.
//   label, about   its name, and one line on the loading screen
//   craft          what the pilot launches in: 'plan' (the game's lesson craft), 'hero' (one of their side's Heroes),
//                  'roles' (their side's first craft of ACADEMY_ROLES), or 'hangar' (they pick it)
//   ship           whether there is a target ship
//   alone          whether the pilot flies without wingmen
//   locked         whether each control waits for its lesson
//   endless        no last lesson: the pilot leaves from the pause menu, to the end screen with their tally
export const ACADEMY_PARTS = [
  {
    id: 'basic',
    label: 'Basic Training',
    about: 'Learn the controls, then destroy a hardpoint and shoot down a drone.',
    craft: 'plan',
    ship: true,
    locked: true
  },
  {
    id: 'heroes',
    label: 'Heroes and Villains',
    about: 'Fly a Hero, then shoot down an enemy Hero.',
    craft: 'hero',
    alone: true
  },
  {
    id: 'types',
    label: 'Fighter Types',
    about: 'Fly an interceptor, a multirole fighter and a bomber against the targets they are best at.',
    craft: 'roles',
    ship: true,
    alone: true
  },
  {
    id: 'practice',
    label: 'Target Practice',
    about: 'Pick any craft and shoot down drones that fly like Easy, Medium, Hard and Hardcore pilots.',
    craft: 'hangar',
    alone: true,
    endless: true
  }
];

// The roles Fighter Types flies, in turn (the Hangar's kinds of craft).
export const ACADEMY_ROLES = ['interceptor', 'multirole', 'bomber'];

// Target Practice's drones: the AI skill each is flown at (sfdifficulty.js), its name on the end screen, and its label and colour on the HUD.
export const ACADEMY_DRONES = [
  { skill: 'easy', name: 'Easy', label: 'EASY', color: '#7dff9c' },
  { skill: 'medium', name: 'Medium', label: 'MEDIUM', color: '#ffd84a' },
  { skill: 'hard', name: 'Hard', label: 'HARD', color: '#ff9a3c' },
  { skill: 'hardcore', name: 'Hardcore', label: 'HARDCORE', color: '#ff5a5a' }
];

// The part of this id (Basic Training for any other).
export const academyPart = id => ACADEMY_PARTS.find(p => p.id === id) || ACADEMY_PARTS[0];

// The part after this one that this game has (`has`: sfacademy.js academyHas), or null after the last.
export const nextAcademyPart = (id, has = () => true) => ACADEMY_PARTS.slice(ACADEMY_PARTS.indexOf(academyPart(id)) + 1).find(p => has(p.id)) || null;

// The parts this browser's pilot has finished, for the marks on the menu.
const STORE = 'swr.sfacademy';
export function finishedParts() {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || '[]');
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}
export function finishPart(id) {
  try {
    localStorage.setItem(STORE, JSON.stringify([...finishedParts().add(id)]));
  } catch {}
}
