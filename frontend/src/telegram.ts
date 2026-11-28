import { backButton, hapticFeedback, init, initData, isTMA, mainButton, miniApp, openLink, themeParams, viewport } from '@telegram-apps/sdk';

export function initializeTelegram(): boolean {
  if (!isTMA()) return false;
  try {
    init();
    themeParams.mount();
    themeParams.bindCssVars();
    miniApp.ready();
    viewport.expand();
    void viewport.mount().then(() => viewport.bindCssVars()).catch(() => {
      // Старые клиенты могут не сообщать размеры; остаются CSS safe-area и svh.
    });
    return true;
  } catch {
    return false;
  }
}

export function applyStartLink(telegram: boolean) {
  const location = new URL(window.location.href);
  if (location.pathname !== '/') return;
  const fragment = new URLSearchParams(location.hash.slice(1));
  let start = location.searchParams.get('tgWebAppStartParam') ?? fragment.get('tgWebAppStartParam');
  if (!start && telegram && fragment.has('tgWebAppData')) {
    initData.restore();
    start = initData.startParam() ?? null;
  }
  const slug = start?.match(/^show_([a-z0-9-]{1,100})$/)?.[1];
  if (!slug) return;
  location.pathname = '/shows/' + slug;
  location.searchParams.delete('tgWebAppStartParam');
  window.history.replaceState(null, '', location);
}

export function openTicketLink(href: string) {
  const url = new URL(href, window.location.origin);
  if (openLink.isAvailable() && url.protocol === 'https:') {
    try {
      openLink(url);
      return;
    } catch {
      // Некоторые клиенты не поддерживают открытие внешних ссылок.
    }
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function ticketTap() {
  if (hapticFeedback.impactOccurred.isAvailable()) hapticFeedback.impactOccurred('light');
}

export function showTelegramBack(onBack: () => void) {
  if (!backButton.mount.isAvailable()) return;
  backButton.mount();
  backButton.show();
  const off = backButton.onClick(onBack);
  return () => {
    off();
    backButton.hide();
    backButton.unmount();
  };
}

export function showTelegramMain(onClick: () => void) {
  if (!mainButton.mount.isAvailable()) return;
  mainButton.mount();
  mainButton.setParams({ text: 'Выбрать сеанс', isVisible: true, isEnabled: true });
  const off = mainButton.onClick(onClick);
  return () => {
    off();
    mainButton.setParams({ isVisible: false });
    mainButton.unmount();
  };
}
