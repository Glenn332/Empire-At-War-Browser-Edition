// Install only in the isolated desktop battle worker, before its simulation is
// created. All network peers must run the same app build and math implementation.
export async function installSimMath() {
  const response = await fetch(new URL('./simmath.wasm', import.meta.url));
  if (!response.ok) throw new Error(`Could not load simulation math (${response.status})`);
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  const m = instance.exports;
  for (const name of ['sin', 'cos', 'atan2', 'atan', 'asin', 'acos', 'tan', 'exp', 'log', 'pow']) Math[name] = m[name];
  Math.hypot = (...values) => {
    let result = 0;
    for (const value of values) result = m.hypot2(result, Number(value));
    return result;
  };
}
