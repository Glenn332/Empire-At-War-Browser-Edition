// Puts the Starfighter modes' methods on one of the engine's classes. Getters stay getters (Object.assign would read them
// once and keep the value).
export const mixin = (Class, methods) => void Object.defineProperties(Class.prototype, Object.getOwnPropertyDescriptors(methods));
