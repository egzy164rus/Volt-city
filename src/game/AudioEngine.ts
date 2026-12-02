export class AudioEngine {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private motorGain: GainNode | null = null;
  private motorA: OscillatorNode | null = null;
  private motorB: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.65;
  private indicatorTimer = 0;

  async resume() {
    if (!this.context) this.initialize();
    if (this.context?.state === 'suspended') await this.context.resume();
  }

  private initialize() {
    this.context = new AudioContext();
    this.master = this.context.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.context.destination);

    const motorFilter = this.context.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 750;
    this.motorGain = this.context.createGain();
    this.motorGain.gain.value = 0;
    this.motorGain.connect(motorFilter);
    motorFilter.connect(this.master);
    this.motorA = this.context.createOscillator();
    this.motorA.type = 'sawtooth';
    this.motorA.frequency.value = 55;
    this.motorA.connect(this.motorGain);
    this.motorA.start();
    this.motorB = this.context.createOscillator();
    this.motorB.type = 'sine';
    this.motorB.frequency.value = 110;
    const subGain = this.context.createGain();
    subGain.gain.value = 0.35;
    this.motorB.connect(subGain);
    subGain.connect(this.motorGain);
    this.motorB.start();

    this.noiseBuffer = this.context.createBuffer(1, this.context.sampleRate * 2, this.context.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const wind = this.context.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = this.context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 480;
    this.windGain = this.context.createGain();
    this.windGain.gain.value = 0;
    wind.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();
  }

  setVolume(value: number) {
    this.volume = value;
    if (this.master && this.context) this.master.gain.setTargetAtTime(value, this.context.currentTime, 0.04);
  }

  update(dt: number, speed: number, throttle: number, powered: boolean, indicator: boolean) {
    if (!this.context || !this.motorGain || !this.motorA || !this.motorB || !this.windGain) return;
    const now = this.context.currentTime;
    const frequency = 48 + speed * 4.8 + throttle * 36;
    this.motorA.frequency.setTargetAtTime(frequency, now, 0.08);
    this.motorB.frequency.setTargetAtTime(frequency * 2.03, now, 0.08);
    this.motorGain.gain.setTargetAtTime(powered ? 0.025 + throttle * 0.05 + speed * 0.0006 : 0.008, now, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(speed * 0.0025, 0.075), now, 0.15);
    if (indicator) {
      this.indicatorTimer -= dt;
      if (this.indicatorTimer <= 0) {
        this.tone(880, 0.025, 0.025, 'square');
        this.indicatorTimer = 0.72;
      }
    } else this.indicatorTimer = 0;
  }

  private tone(frequency: number, duration: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
    if (!this.context || !this.master) return;
    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(this.master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  click() { this.tone(620, 0.055, 0.035, 'sine'); }
  chime() { this.tone(660, 0.18, 0.055); this.tone(880, 0.25, 0.05, 'sine', 0.16); }
  horn() {
    this.tone(270, 0.48, 0.12, 'sawtooth');
    this.tone(340, 0.46, 0.08, 'sawtooth');
  }
  collision() { this.tone(72, 0.32, 0.16, 'sawtooth'); }

  pneumatic() {
    if (!this.context || !this.master || !this.noiseBuffer) return;
    const source = this.context.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = this.context.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 900;
    const gain = this.context.createGain();
    const now = this.context.currentTime;
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(now);
    source.stop(now + 0.6);
  }
}
