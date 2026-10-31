export const DEMO_STORAGE_KEY = 'demoModeEnabled';
export function demoEnabled(): boolean {
  return new URLSearchParams(window.location.search).get('demo') === '1' || sessionStorage.getItem(DEMO_STORAGE_KEY) === '1';
}
export function resetDemoMode() {
  sessionStorage.removeItem(DEMO_STORAGE_KEY);
  window.dispatchEvent(new Event('accounting-app:demo-reset'));
}
