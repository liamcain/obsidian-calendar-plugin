/* eslint-disable @typescript-eslint/no-empty-function */
export class TFile {}
export class Plugin {
  private cleanups: (() => void)[] = [];
  constructor(public app: unknown) {}
  register(cb: () => void): void {
    this.cleanups.push(cb);
  }
  unload(): void {
    this.cleanups.forEach((cb) => cb());
  }
  registerView(): void {}
  addCommand(): void {}
  addSettingTab(): void {}
  async loadData(): Promise<unknown> {
    return null;
  }
  async saveData(_data: unknown): Promise<void> {}
}
export class PluginSettingTab {}
export class Modal {}
export class Notice {}
export const Platform = { isDesktopApp: true };
export const requestUrl = jest.fn();
export function normalizePath(): string {
  return "";
}
