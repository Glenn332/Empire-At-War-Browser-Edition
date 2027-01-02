// How a game mode is seen in a VR headset, from <Headset> in its XML. Without it the cockpits, the deploy screen and the
// scoreboard of the mode are there, with the few marks of the game in place of a HUD.
const yes = text => /^(yes|true|1)$/i.test(String(text || '').trim());

function within(node, name, usual, least, most) {
  const value = parseFloat(node.attrs[name]);
  return Number.isFinite(value) ? Math.min(most, Math.max(least, value)) : usual;
}

// Widths of the HUD in degrees, the rest in metres.
export const USUAL_SCREEN = { width: 2.2, distance: 1.7 };

export function readHeadset(node) {
  if (!node) return null;
  return {
    startsInside: !/^behind$/i.test(String(node.attrs.Start_View || '').trim()),
    hud: yes(node.attrs.HUD) ? { width: within(node, 'HUD_Width', 80, 40, 110), distance: within(node, 'HUD_Distance', 60, 1, 200) } : null,
    screen: {
      width: within(node, 'Screen_Width', USUAL_SCREEN.width, 0.8, 5),
      distance: within(node, 'Screen_Distance', USUAL_SCREEN.distance, 0.6, 5)
    }
  };
}
