// Shared transcendental operations for desktop network simulations. AssemblyScript
// implements these in WebAssembly instead of delegating to the host JS engine.
export function sin(x: f64): f64 { return Math.sin(x); }
export function cos(x: f64): f64 { return Math.cos(x); }
export function atan2(y: f64, x: f64): f64 { return Math.atan2(y, x); }
export function atan(x: f64): f64 { return Math.atan(x); }
export function asin(x: f64): f64 { return Math.asin(x); }
export function acos(x: f64): f64 { return Math.acos(x); }
export function tan(x: f64): f64 { return Math.tan(x); }
export function exp(x: f64): f64 { return Math.exp(x); }
export function log(x: f64): f64 { return Math.log(x); }
export function pow(x: f64, y: f64): f64 { return Math.pow(x, y); }
export function hypot2(x: f64, y: f64): f64 { return Math.hypot(x, y); }
