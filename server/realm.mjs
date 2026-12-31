// A window of its own for a game that a page would open in a frame: own globals and own copies of the game's modules,
// in the same thread, so the game around it and the game inside it reach each other's objects as two frames do.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { FENGARI, libraryAddress } from './libraries.mjs';
import { installPageStandIns } from './standins.mjs';

const RUNTIME_GLOBALS = [
  'AbortController',
  'AbortSignal',
  'Blob',
  'CompressionStream',
  'DecompressionStream',
  'Event',
  'EventTarget',
  'Headers',
  'ReadableStream',
  'Request',
  'Response',
  'TextDecoder',
  'TextEncoder',
  'URL',
  'URLSearchParams',
  'WebSocket',
  'atob',
  'btoa',
  'console',
  'crypto',
  'fetch',
  'navigator',
  'performance',
  'queueMicrotask',
  'structuredClone'
];

// Node never lets go of what a WebAssembly.instantiate answered, nor of the window it was answered in. Compiled here and
// now, nothing is left behind.
async function instantiate(source, imports) {
  if (source instanceof WebAssembly.Module) return new WebAssembly.Instance(source, imports);
  const module = new WebAssembly.Module(source);
  return { module, instance: new WebAssembly.Instance(module, imports) };
}
const instantiateStreaming = async (response, imports) => instantiate(await (await response).arrayBuffer(), imports);
const windowWebAssembly = Object.create(WebAssembly, {
  instantiate: { value: instantiate },
  instantiateStreaming: { value: instantiateStreaming }
});

const sources = new Map();
const sourceOf = address => {
  if (!sources.has(address)) sources.set(address, readFileSync(fileURLToPath(address), 'utf8'));
  return sources.get(address);
};

// Node keeps every module it was given for as long as the process runs, and with it the window and the whole game in it.
// Without its inner handle the module is let go.
function release(module) {
  for (const key of Object.getOwnPropertySymbols(module)) module[key] = undefined;
}

export class Realm {
  constructor({ address, parent, threads }) {
    this.window = vm.createContext(vm.constants.DONT_CONTEXTIFY);
    this.modules = new Map();
    this.timers = new Set();
    this.threads = new Set();
    this.channels = new Set();
    this.closed = false;
    for (const name of RUNTIME_GLOBALS) this.window[name] = globalThis[name];
    this.window.WebAssembly = windowWebAssembly;
    // (before there is a document: the Lua machine looks for one and then expects a whole browser)
    vm.runInContext(`(function (window) {${sourceOf(FENGARI)}\n})`, this.window)(this.window);
    installPageStandIns(this.window, { address, parent, storage: parent.localStorage });
    const { autosaveMinutes, autosaveKeep, resultsSeconds, pageSettings } = parent;
    Object.assign(this.window, { autosaveMinutes, autosaveKeep, resultsSeconds, pageSettings, ...pageSettings });
    this.installTimers();
    this.installThreads(threads);
    this.installChannels();
  }

  // What a game leaves running ends with its window.
  installTimers() {
    for (const [start, stop] of [
      ['setTimeout', 'clearTimeout'],
      ['setInterval', 'clearInterval']
    ]) {
      this.window[start] = (run, ...rest) => {
        if (this.closed) return undefined;
        const once = start === 'setTimeout';
        const timer = globalThis[start](
          (...values) => {
            if (once) this.timers.delete(timer);
            if (!this.closed) run(...values);
          },
          ...rest
        );
        this.timers.add(timer);
        return timer;
      };
      this.window[stop] = timer => {
        this.timers.delete(timer);
        globalThis[stop](timer);
      };
    }
  }

  installThreads(GameThread) {
    const { threads } = this;
    this.window.Worker = class extends GameThread {
      constructor(address) {
        super(address);
        threads.add(this);
      }

      terminate() {
        threads.delete(this);
        super.terminate();
      }
    };
  }

  // (an open port keeps whoever listens on it)
  installChannels() {
    const { channels } = this;
    this.window.MessageChannel = class extends MessageChannel {
      constructor() {
        super();
        channels.add(this);
      }
    };
  }

  module(address) {
    const known = this.modules.get(address);
    if (known) return known;
    const module = new vm.SourceTextModule(sourceOf(address), {
      identifier: address,
      context: this.window,
      initializeImportMeta: meta => void (meta.url = address),
      importModuleDynamically: specifier => this.evaluated(resolved(specifier, address))
    });
    this.modules.set(address, module);
    return module;
  }

  async evaluated(address) {
    // (a script that was still loading as its window closed gets no answer)
    if (this.closed) return new Promise(() => {});
    const module = this.module(address);
    if (module.status === 'unlinked') await module.link((specifier, from) => this.module(resolved(specifier, from.identifier)));
    await module.evaluate();
    return module;
  }

  async import(address) {
    return (await this.evaluated(address)).namespace;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const thread of [...this.threads]) thread.terminate();
    for (const { port1, port2 } of this.channels) {
      port1.close();
      port2.close();
    }
    this.channels.clear();
    for (const module of this.modules.values()) release(module);
    this.modules.clear();
    // (the compiled code of a module stays for a while, and knows this realm)
    this.window = null;
  }
}

const resolved = (specifier, from) => libraryAddress(specifier) ?? new URL(specifier, from).href;
