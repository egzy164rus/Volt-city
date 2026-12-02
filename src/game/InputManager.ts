import { clamp, damp } from './utils';
import type { DriveInput } from './Trolleybus';

interface PedalPointer { id: number; value: number }

export class InputManager {
  enabled = false;
  sensitivity = 1;
  autoCenter = true;
  private keys = new Set<string>();
  private wheelElement: HTMLElement | null = null;
  private wheelVisual: HTMLElement | null = null;
  private wheelPointer: number | null = null;
  private wheelLastAngle = 0;
  private wheelAngle = 0;
  private readonly maxWheelAngle = Math.PI * 3;
  private throttlePointer: PedalPointer | null = null;
  private brakePointer: PedalPointer | null = null;
  private throttle = 0;
  private brake = 0;

  constructor() {
    window.addEventListener('keydown', (event) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
      this.keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    document.addEventListener('contextmenu', (event) => {
      if ((event.target as HTMLElement).closest('.game-control')) event.preventDefault();
    });
  }

  bindWheel(element: HTMLElement, visual: HTMLElement) {
    this.wheelElement = element;
    this.wheelVisual = visual;
    const angle = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      return Math.atan2(event.clientY - (rect.top + rect.height / 2), event.clientX - (rect.left + rect.width / 2));
    };
    element.addEventListener('pointerdown', (event) => {
      if (!this.enabled || this.wheelPointer !== null) return;
      event.preventDefault();
      this.wheelPointer = event.pointerId;
      this.wheelLastAngle = angle(event);
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.wheelPointer) return;
      event.preventDefault();
      const current = angle(event);
      const delta = Math.atan2(Math.sin(current - this.wheelLastAngle), Math.cos(current - this.wheelLastAngle));
      this.wheelAngle = clamp(this.wheelAngle + delta * this.sensitivity, -this.maxWheelAngle, this.maxWheelAngle);
      this.wheelLastAngle = current;
    });
    const release = (event: PointerEvent) => {
      if (event.pointerId === this.wheelPointer) this.wheelPointer = null;
    };
    element.addEventListener('pointerup', release);
    element.addEventListener('pointercancel', release);
    element.addEventListener('lostpointercapture', release);
  }

  bindPedal(element: HTMLElement, type: 'throttle' | 'brake') {
    const update = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      const value = clamp((rect.bottom - event.clientY) / rect.height * 1.35, 0.12, 1);
      if (type === 'throttle') this.throttlePointer = { id: event.pointerId, value };
      else this.brakePointer = { id: event.pointerId, value };
      element.style.setProperty('--pedal-value', `${Math.round(value * 100)}%`);
    };
    element.addEventListener('pointerdown', (event) => {
      if (!this.enabled) return;
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      update(event);
      element.classList.add('pressed');
    });
    element.addEventListener('pointermove', (event) => {
      const pointer = type === 'throttle' ? this.throttlePointer : this.brakePointer;
      if (pointer?.id === event.pointerId) update(event);
    });
    const release = (event: PointerEvent) => {
      const pointer = type === 'throttle' ? this.throttlePointer : this.brakePointer;
      if (pointer?.id !== event.pointerId) return;
      if (type === 'throttle') this.throttlePointer = null;
      else this.brakePointer = null;
      element.classList.remove('pressed');
      element.style.setProperty('--pedal-value', '0%');
    };
    element.addEventListener('pointerup', release);
    element.addEventListener('pointercancel', release);
    element.addEventListener('lostpointercapture', release);
  }

  update(dt: number): DriveInput {
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    if (this.wheelPointer === null) {
      if (left || right) {
        const direction = (left ? -1 : 0) + (right ? 1 : 0);
        this.wheelAngle = damp(this.wheelAngle, direction * this.maxWheelAngle * 0.58, 4.2, dt);
      } else if (this.autoCenter) {
        this.wheelAngle = damp(this.wheelAngle, 0, 2.2, dt);
        if (Math.abs(this.wheelAngle) < 0.001) this.wheelAngle = 0;
      }
    }
    const throttleKeyboard = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brakeKeyboard = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const throttleTarget = Math.max(this.throttlePointer?.value ?? 0, throttleKeyboard);
    const brakeTarget = Math.max(this.brakePointer?.value ?? 0, brakeKeyboard);
    this.throttle = damp(this.throttle, throttleTarget, throttleTarget > this.throttle ? 9 : 14, dt);
    this.brake = damp(this.brake, brakeTarget, brakeTarget > this.brake ? 12 : 16, dt);
    if (this.wheelVisual) this.wheelVisual.style.transform = `rotate(${this.wheelAngle * 180 / Math.PI}deg)`;
    return {
      steer: clamp(this.wheelAngle / (this.maxWheelAngle * 0.72), -1, 1),
      throttle: this.enabled ? this.throttle : 0,
      brake: this.enabled ? this.brake : 0
    };
  }

  reset() {
    this.keys.clear();
    this.wheelPointer = null;
    this.throttlePointer = null;
    this.brakePointer = null;
    this.throttle = 0;
    this.brake = 0;
    this.wheelAngle = 0;
    this.wheelLastAngle = 0;
    if (this.wheelVisual) this.wheelVisual.style.transform = 'rotate(0deg)';
    document.querySelectorAll('.pedal').forEach((element) => {
      element.classList.remove('pressed');
      (element as HTMLElement).style.setProperty('--pedal-value', '0%');
    });
  }
}
