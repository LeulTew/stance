export interface TelegramWebAppUser {
  id: number;
  is_bot?: boolean;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  is_premium?: boolean;
  photo_url?: string;
}

export interface TelegramWebAppInitData {
  query_id?: string;
  user?: TelegramWebAppUser;
  receiver?: TelegramWebAppUser;
  auth_date?: number;
  hash?: string;
  start_param?: string;
  chat_type?: string;
  chat_instance?: string;
}

export interface TelegramSafeAreaInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  link_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
  header_bg_color?: string;
  bottom_bar_bg_color?: string;
  accent_text_color?: string;
  section_bg_color?: string;
  section_header_text_color?: string;
  subtitle_text_color?: string;
  destructive_text_color?: string;
}

export interface TelegramBackButton {
  isVisible: boolean;
  show(): void;
  hide(): void;
  onClick(callback: () => void): void;
  offClick(callback: () => void): void;
}

export interface TelegramHapticFeedback {
  impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
  notificationOccurred(type: 'error' | 'success' | 'warning'): void;
  selectionChanged(): void;
}

export type TelegramHomeScreenStatus = 'unsupported' | 'unknown' | 'added' | 'missed';

export type TelegramColorKey = 'bg_color' | 'secondary_bg_color' | `#${string}` | (string & {});

export type TelegramBottomBarColorKey =
  | 'bg_color'
  | 'secondary_bg_color'
  | 'bottom_bar_bg_color'
  | `#${string}`
  | (string & {});

export type TelegramWebAppEventType =
  | 'themeChanged'
  | 'viewportChanged'
  | 'mainButtonClicked'
  | 'backButtonClicked'
  | 'settingsButtonClicked'
  | 'invoiceClosed'
  | 'popupClosed'
  | 'qrTextReceived'
  | 'scanQrPopupClosed'
  | 'clipboardTextReceived'
  | 'writeAccessRequested'
  | 'contactRequested'
  | 'biometricManagerUpdated'
  | 'biometricAuthRequested'
  | 'biometricTokenUpdated'
  | 'activated'
  | 'deactivated'
  | 'safeAreaChanged'
  | 'contentSafeAreaChanged'
  | 'fullscreenChanged'
  | 'fullscreenFailed'
  | 'homeScreenAdded'
  | 'homeScreenChecked'
  | (string & {});

/** Telegram Mini Apps WebApp client surface (Bot API 6.2 through 8.x). */
export interface TelegramWebApp {
  initData: string;
  initDataUnsafe: TelegramWebAppInitData;
  version: string;
  platform: string;
  colorScheme?: 'light' | 'dark';
  themeParams?: TelegramThemeParams;
  isExpanded: boolean;
  viewportHeight?: number;
  viewportStableHeight?: number;
  safeAreaInset?: TelegramSafeAreaInsets;
  contentSafeAreaInset?: TelegramSafeAreaInsets;
  headerColor?: string;
  backgroundColor?: string;
  bottomBarColor?: string;
  isVerticalSwipesEnabled?: boolean;
  isClosingConfirmationEnabled?: boolean;
  isFullscreen?: boolean;
  isActive?: boolean;
  BackButton: TelegramBackButton;
  HapticFeedback: TelegramHapticFeedback;
  isVersionAtLeast(version: string): boolean;
  setHeaderColor(color: TelegramColorKey): void;
  setBackgroundColor(color: TelegramColorKey): void;
  setBottomBarColor?(color: TelegramBottomBarColorKey): void;
  enableVerticalSwipes?(): void;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  disableClosingConfirmation?(): void;
  ready(): void;
  expand(): void;
  close(): void;
  showConfirm(message: string, callback?: (confirmed: boolean) => void): void;
  openLink(url: string, options?: { try_instant_view?: boolean }): void;
  openTelegramLink(url: string): void;
  checkHomeScreenStatus?(callback?: (status: TelegramHomeScreenStatus) => void): void;
  addToHomeScreen?(): void;
  requestWriteAccess?(callback?: (granted: boolean) => void): void;
  onEvent(eventType: TelegramWebAppEventType, eventHandler: (data?: unknown) => void): void;
  offEvent(eventType: TelegramWebAppEventType, eventHandler: (data?: unknown) => void): void;
}

export interface TelegramWebviewProxy {
  postEvent(eventType: string, eventData: string): void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
    TelegramWebviewProxy?: TelegramWebviewProxy;
  }
}
