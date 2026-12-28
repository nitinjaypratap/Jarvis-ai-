import { getActiveTargetPackage } from '../../lib/nativeBridge';
import {
  SCREEN_COACH_EVENT,
  loadScreenCoachSnapshot,
  setScreenCoachPrivacyPausedControl,
  startScreenCoachControl,
  stopScreenCoachControl,
  type ScreenCoachSnapshot,
} from '../../utils/screenCoach';
import type { ScreenControlAdapter, ScreenControlStatus } from './types';

function mapSnapshotToStatus(snapshot: ScreenCoachSnapshot): ScreenControlStatus {
  const activePackage = getActiveTargetPackage();
  const connected =
    snapshot.status === 'active' ||
    snapshot.hasProjection ||
    snapshot.permissions.accessibility;

  return {
    connected,
    status: snapshot.status,
    hasProjection: snapshot.hasProjection,
    privacyPaused: snapshot.privacyPaused,
    accessibilityConnected: snapshot.permissions.accessibility,
    activePackageName: activePackage,
    lastError: snapshot.lastError || '',
  };
}

/**
 * Default ScreenControlAdapter wrapping existing JARVIS ScreenCoach / MediaProjection /
 * Accessibility services WITHOUT coupling Phase 01 UI directly to low-level control APIs.
 */
export class JarvisScreenControlAdapter implements ScreenControlAdapter {
  public getStatus(): ScreenControlStatus {
    return mapSnapshotToStatus(loadScreenCoachSnapshot());
  }

  public getActivePackageName(): string | null {
    return getActiveTargetPackage();
  }

  public start(): ScreenControlStatus {
    return mapSnapshotToStatus(startScreenCoachControl());
  }

  public stop(): ScreenControlStatus {
    return mapSnapshotToStatus(stopScreenCoachControl());
  }

  public setPrivacyPaused(paused: boolean): ScreenControlStatus {
    return mapSnapshotToStatus(setScreenCoachPrivacyPausedControl(paused));
  }

  public subscribe(listener: (status: ScreenControlStatus) => void): () => void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return () => {
        // No-op in non-browser runtimes
      };
    }

    const handleSync = () => {
      listener(this.getStatus());
    };

    window.addEventListener(SCREEN_COACH_EVENT, handleSync);
    window.addEventListener('jarvis-screen-coach-event', handleSync);
    window.addEventListener('focus', handleSync);

    return () => {
      window.removeEventListener(SCREEN_COACH_EVENT, handleSync);
      window.removeEventListener('jarvis-screen-coach-event', handleSync);
      window.removeEventListener('focus', handleSync);
    };
  }
}

export const defaultScreenControlAdapter: ScreenControlAdapter = new JarvisScreenControlAdapter();
