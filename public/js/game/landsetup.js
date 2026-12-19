import { db } from '../gamedata.js';

export function startLandSetup(game, saved) {
  if (saved && !saved.setupPhase) return;
  if (!saved && !db.constants.bool('SetupPhaseEnabled', false)) return;
  const phase = saved?.setupPhase;
  game.setupPhase = {
    ready: new Set(phase?.ready),
    remaining: phase?.remaining ?? null,
    suspended: phase?.suspended ?? !!game.world.aiSuspended
  };
  game.world.aiSuspended = true;
}

export function readyForLandBattle(game, side) {
  const phase = game.setupPhase;
  if (!phase || !game.players[side]?.human) return;
  phase.ready.add(side);
  phase.remaining ??= db.constants.num('SetupPhaseCountdownSeconds', 5);
}

export function stepLandSetup(game, seconds) {
  const phase = game.setupPhase;
  if (!phase || phase.remaining === null) return;
  phase.remaining -= seconds;
  if (phase.remaining > 1e-8 && game.players.some((player, side) => player.human && !phase.ready.has(side))) return;
  game.world.aiSuspended = phase.suspended;
  game.tacticalStory?.generic('end_setup');
  game.setupPhase = null;
}

export function setupPrompt(phase) {
  if (phase.remaining === null) return db.t('TEXT_SETUP_PHASE_PRESS_END');
  return db.t('TEXT_SETUP_PHASE_COUNTDOWN').replace('%d', String(Math.floor(phase.remaining + 0.5)));
}
