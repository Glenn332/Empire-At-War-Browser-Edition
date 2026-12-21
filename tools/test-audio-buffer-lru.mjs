import assert from 'node:assert/strict';

const decoders = new Map();
const fetchCounts = new Map();

function soundKeyFromUrl(input) {
  const match = /asset\/([^?]+)/.exec(String(input));
  return match ? decodeURIComponent(match[1]) : String(input);
}

globalThis.fetch = async input => {
  const file = soundKeyFromUrl(input);
  fetchCounts.set(file, (fetchCounts.get(file) || 0) + 1);
  const spec = decoders.get(file);
  if (!spec || spec.status === 404) return new Response(null, { status: 404 });
  if (spec.fetchError) throw spec.fetchError;
  return new Response(new TextEncoder().encode(file), { status: 200 });
};

const { Audio } = await import('../public/js/audio.js');

function makeAudio(maxBufferBytes) {
  const audio = new Audio();
  if (maxBufferBytes !== undefined) audio.maxBufferBytes = maxBufferBytes;
  audio.ctx = {
    async decodeAudioData(arrayBuffer) {
      const file = new TextDecoder().decode(arrayBuffer);
      const spec = decoders.get(file);
      if (spec?.decode) return spec.decode(file);
      return {
        length: spec.length,
        numberOfChannels: spec.channels || 1,
        sampleRate: 44100,
        duration: spec.length / 44100
      };
    }
  };
  return audio;
}

const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const settle = () => new Promise(resolve => setImmediate(resolve));

function cachedBytes(audio) {
  let total = 0;
  for (const size of audio.bufferSizes?.values() || []) total += size;
  return total;
}

// 1. Default budget is exported/positive and enforced across 500 distinct buffers.
{
  const audio = makeAudio();
  const cap = audio.maxBufferBytes;
  assert.ok(Number.isFinite(cap) && cap > 0, 'audio.maxBufferBytes must be a positive finite budget');
  // 500 stereo buffers of 128 KiB each = 62.5 MiB total > 48 MiB default cap.
  const samples = 16384; // 16384 * 2 * 4 = 131072 bytes (128 KiB)
  const expectedSize = samples * 2 * 4;
  for (let i = 0; i < 500; i++) {
    const file = `Data/Audio/SFX/cap_${i}.wav`;
    decoders.set(file, { length: samples, channels: 2 });
    const buf = await audio.buffer(file, 'English');
    assert.equal(buf.length, samples);
    assert.ok(audio.bufferBytes <= cap, `cached bytes (${audio.bufferBytes}) exceeded cap (${cap}) after loading ${i}`);
  }
  assert.equal(audio.bufferBytes, cachedBytes(audio), 'bufferBytes must match sum of tracked bufferSizes');
  assert.ok(audio.buffers.size <= Math.floor(cap / expectedSize), 'buffers map must evict old entries to stay within cap');
  assert.ok(!audio.buffers.has('DATA/AUDIO/SFX/CAP_0.WAV|language=English'), 'oldest buffer should be evicted');
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/CAP_499.WAV|language=English'), 'newest buffer should remain cached');
}

// 2. LRU promotion on hit: frequently replayed SFX stays cached while old one-shots evict.
{
  // Cap fits exactly 3 mono buffers of 1000 bytes each (length = 250, channels = 1 -> 1000 bytes).
  const audio = makeAudio(3000);
  for (const name of ['hot', 'shot1', 'shot2', 'shot3']) {
    decoders.set(`Data/Audio/SFX/${name}.wav`, { length: 250, channels: 1 });
  }
  await audio.buffer('Data/Audio/SFX/hot.wav', 'English');
  await audio.buffer('Data/Audio/SFX/shot1.wav', 'English');
  await audio.buffer('Data/Audio/SFX/shot2.wav', 'English');
  assert.equal(audio.bufferBytes, 3000);

  // Replay 'hot' so it becomes MRU; 'shot1' becomes LRU.
  await audio.buffer('Data/Audio/SFX/hot.wav', 'English');
  assert.equal(fetchCounts.get('Data/Audio/SFX/hot.wav'), 1, 'cache hit must not refetch');

  // Loading 'shot3' must evict 'shot1', keeping 'hot', 'shot2', 'shot3'.
  await audio.buffer('Data/Audio/SFX/shot3.wav', 'English');
  assert.equal(audio.bufferBytes, 3000);
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/HOT.WAV|language=English'), 'promoted hot SFX must remain cached');
  assert.ok(!audio.buffers.has('DATA/AUDIO/SFX/SHOT1.WAV|language=English'), 'oldest unplayed SFX must be evicted');
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/SHOT2.WAV|language=English'));
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/SHOT3.WAV|language=English'));
}

// 3. Single buffer larger than the cap stays cached (newest single buffer retained).
{
  const audio = makeAudio(1000);
  decoders.set('Data/Audio/SFX/small.wav', { length: 100, channels: 1 }); // 400 bytes
  decoders.set('Data/Audio/SFX/huge.wav', { length: 500, channels: 1 }); // 2000 bytes > 1000 cap
  await audio.buffer('Data/Audio/SFX/small.wav', 'English');
  await audio.buffer('Data/Audio/SFX/huge.wav', 'English');
  assert.equal(audio.buffers.size, 1, 'oversized newest buffer evicts older entries and stays cached');
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/HUGE.WAV|language=English'));
  assert.equal(audio.bufferBytes, 2000);

  // Once a normal buffer arrives, the oversized buffer is evicted.
  await audio.buffer('Data/Audio/SFX/small.wav', 'English');
  assert.equal(audio.buffers.size, 1);
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/SMALL.WAV|language=English'));
  assert.equal(audio.bufferBytes, 400);
}

// 4. Pending (in-flight) decodes are never evicted while resolved buffers evict; late external replacement is guarded.
{
  const audio = makeAudio(1000);
  const pending = deferred();
  let decodeCalls = 0;
  decoders.set('Data/Audio/SFX/slow.wav', {
    decode() {
      decodeCalls++;
      return pending.promise;
    }
  });
  decoders.set('Data/Audio/SFX/filler1.wav', { length: 150, channels: 1 }); // 600 bytes
  decoders.set('Data/Audio/SFX/filler2.wav', { length: 150, channels: 1 }); // 600 bytes

  const p1 = audio.buffer('Data/Audio/SFX/slow.wav', 'English');
  await audio.buffer('Data/Audio/SFX/filler1.wav', 'English');
  await audio.buffer('Data/Audio/SFX/filler2.wav', 'English');
  // filler1 must be evicted to stay within 1000B, while slow.wav (still pending) stays in buffers and isn't re-fetched.
  assert.ok(!audio.buffers.has('DATA/AUDIO/SFX/FILLER1.WAV|language=English'), 'oldest resolved buffer must be evicted');
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/SLOW.WAV|language=English'), 'in-flight decode must not be evicted');
  assert.equal(audio.buffer('Data/Audio/SFX/slow.wav', 'English'), p1, 're-requesting in-flight decode reuses same promise');
  assert.equal(decodeCalls, 1, 'in-flight decode must not trigger duplicate decode');
  assert.equal(audio.bufferBytes, 600);

  // Resolve slow.wav; its 500 bytes push total to 1100 > 1000, evicting filler2.
  pending.resolve({ length: 125, numberOfChannels: 1, sampleRate: 44100, duration: 125 / 44100 }); // 500 bytes
  const b1 = await p1;
  await settle();
  assert.equal(b1.length, 125);
  assert.equal(audio.bufferBytes, 500);
  assert.equal(audio.bufferBytes, cachedBytes(audio));
  assert.ok(audio.buffers.has('DATA/AUDIO/SFX/SLOW.WAV|language=English'));
  assert.ok(!audio.buffers.has('DATA/AUDIO/SFX/FILLER2.WAV|language=English'));
}

// 5. Missing/failed/null decodes are cached so they never re-fetch on repeated plays, without inflating byte accounting.
{
  const audio = makeAudio(1000);
  decoders.set('Data/Audio/SFX/missing.wav', { status: 404 });
  decoders.set('Data/Audio/SFX/corrupt.wav', {
    decode() {
      throw new Error('decode failed');
    }
  });
  decoders.set('Data/Audio/SFX/null_decode.wav', {
    decode() {
      return null;
    }
  });
  for (let i = 0; i < 10; i++) {
    assert.equal(await audio.buffer('Data/Audio/SFX/missing.wav', 'English'), null);
    assert.equal(await audio.buffer('Data/Audio/SFX/corrupt.wav', 'English'), null);
    assert.equal(await audio.buffer('Data/Audio/SFX/null_decode.wav', 'English'), null);
  }
  assert.equal(fetchCounts.get('Data/Audio/SFX/missing.wav'), 1, '404 sound must only fetch once');
  assert.equal(fetchCounts.get('Data/Audio/SFX/corrupt.wav'), 1, 'corrupt sound must only fetch once');
  assert.equal(fetchCounts.get('Data/Audio/SFX/null_decode.wav'), 1, 'null decode must only fetch once');
  assert.equal(await audio.buffer(undefined, 'English'), null, 'bad input resolves null instead of throwing');
  assert.equal(audio.buffers.size, 0, 'failed/null decodes must not occupy live buffer map');
  assert.equal(audio.bufferSizes.size, 0);
  assert.equal(audio.bufferBytes, 0);
}

console.log('audio buffer LRU ok');
