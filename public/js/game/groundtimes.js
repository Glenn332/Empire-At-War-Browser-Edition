// What the weather is so many seconds into a battle: each phase lasts its seconds and then turns into the next over its
// ease, round and round.
export function weatherAt(phases, time) {
  const whole = phases.reduce((sum, phase) => sum + phase.seconds + phase.ease, 0);
  let left = time % whole;
  for (const [i, phase] of phases.entries()) {
    const next = phases[(i + 1) % phases.length],
      share = left < phase.seconds ? 0 : (left - phase.seconds) / phase.ease,
      between = name => (phase[name] || 0) + ((next[name] || 0) - (phase[name] || 0)) * share;
    if (share < 1) return { name: phase.name, level: between('strength'), lightning: between('lightning'), fog: between('fog') };
    left -= phase.seconds + phase.ease;
  }
  return { name: 'clear', level: 0, lightning: 0, fog: 0 };
}
