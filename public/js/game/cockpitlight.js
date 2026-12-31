// What the script of a cockpit's lights can change (<Light> in the file of the cockpits, cockpitfiles.js), so that lamps
// follow the state of the craft: a mesh shows or not, and the model's own shaders read values the script sets.
const NAME = /^\w{1,64}$/;
const MOST = 64; // numbers in one value

export class CockpitLight {
  constructor() {
    this.values = []; // those of every surface with a shader of the mod (surfaceMaterials in model.js)
    this.meshes = new Map(); // what draws a mesh, by its name
  }

  add(name, drawn) {
    const key = name.toUpperCase();
    this.meshes.set(key, [...(this.meshes.get(key) || []), ...drawn]);
  }

  setValue(name, numbers) {
    if (typeof name !== 'string' || !NAME.test(name) || !numbers.length) return;
    const value = numbers.slice(0, MOST).map(number => (Number.isFinite(number) ? number : 0));
    for (const values of this.values) values[name] = value;
  }

  showMesh(name, on) {
    for (const mesh of this.meshes.get(String(name).toUpperCase()) || []) mesh.visible = !!on;
  }

  functions() {
    return { Set_Value: (name, ...numbers) => this.setValue(name, numbers), Show_Mesh: (name, on) => this.showMesh(name, on) };
  }
}
