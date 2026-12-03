import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { UI } from './ui/UI';
import { Game } from './game/Game';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const app = document.getElementById('app')!;
const ui = new UI(app);
const game = new Game(ui);

const updateServiceWorker = registerSW({
  immediate: true,
  onNeedReload() {
    ui.toast('Новая версия загружена · перезапускаем игру');
    window.setTimeout(() => window.location.reload(), 250);
  },
  onOfflineReady() { /* The first offline-ready transition needs no interruption. */ }
});

let updateInProgress = false;
window.addEventListener('volt-check-update', async () => {
  if (updateInProgress) return;
  if (!navigator.onLine) {
    ui.toast('Для обновления нужен интернет. Сохранённая версия доступна офлайн.', 'warning');
    return;
  }
  updateInProgress = true;
  try {
    ui.toast(`Проверяем обновление · текущая сборка ${__APP_VERSION__} ${__BUILD_ID__}`);
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((registration) => registration.update()));
    ui.setUpdateAvailable(true);
    await updateServiceWorker(true);
    // Also reload when already current: this guarantees that no old document remains active.
    window.setTimeout(() => window.location.reload(), 500);
  } catch {
    updateInProgress = false;
    ui.toast('Не удалось проверить обновление. Попробуйте ещё раз.', 'error');
  }
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  (window as unknown as { deferredInstallPrompt?: BeforeInstallPromptEvent }).deferredInstallPrompt = event as BeforeInstallPromptEvent;
  ui.setInstallAvailable(true);
});

window.addEventListener('appinstalled', () => {
  (window as unknown as { deferredInstallPrompt?: BeforeInstallPromptEvent }).deferredInstallPrompt = undefined;
  ui.setInstallAvailable(false);
});

game.initialize().catch((error) => {
  console.error('Game initialization failed', error);
  ui.setLoading(1, 'Не удалось запустить 3D-движок');
  const label = document.getElementById('loading-label')!;
  label.textContent = 'Ошибка запуска. Проверьте поддержку WebGL и перезагрузите страницу.';
  label.style.color = '#ff9f90';
});
