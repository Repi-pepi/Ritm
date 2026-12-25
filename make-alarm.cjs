const { writeFileSync } = require('node:fs');

const sampleRate = 24000;
const beat = 0.46;
const melody = [72, 76, 79, 76, 74, 77, 81, 77, 76, 79, 84, 79, 77, 76, 74, 72];
const bass = [48, 53, 57, 55];
const samples = new Float64Array(Math.round(sampleRate * beat * melody.length));

function layer(note, start, duration, volume) {
  const frequency = 440 * 2 ** ((note - 69) / 12);
  const offset = Math.round(start * sampleRate);
  for (let i = 0; i < duration * sampleRate && offset + i < samples.length; i++) {
    const time = i / sampleRate;
    const phase = 2 * Math.PI * frequency * time;
    const envelope = Math.min(1, time / 0.035) * Math.max(0, 1 - time / duration) ** 2;
    samples[offset + i] += volume * envelope * (Math.sin(phase) + 0.21 * Math.sin(2 * phase));
  }
}

melody.forEach((note, i) => layer(note, i * beat, beat * 1.6, 0.25));
bass.forEach((note, i) => layer(note, i * beat * 4, beat * 3.8, 0.13));
const wav = Buffer.alloc(44 + samples.length * 2);
wav.write('RIFF');
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.length * 2, 40);
samples.forEach((value, i) => {
  const fade = Math.min(1, (samples.length - i) / (sampleRate * 0.08));
  wav.writeInt16LE(Math.round(value * fade * 32767), 44 + 2 * i);
});
writeFileSync(process.argv[2], wav);
