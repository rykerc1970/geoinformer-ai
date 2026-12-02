import { useEffect, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  Power,
  RefreshCw,
  RotateCcw,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  PowerActionResult,
  SavedWifiProfile,
  WifiConnectInput,
  WifiStatusPayload,
  WifiUpdateInput,
} from '../types';
import { sortSavedWifiProfiles, sortWifiNetworks } from '../utils/workstationLogic';

interface StationControlsPanelProps {
  backendMode: 'checking' | 'live' | 'offline';
  onFetchWifi?: (scan: boolean) => Promise<WifiStatusPayload>;
  onConnectWifi?: (payload: WifiConnectInput) => Promise<WifiStatusPayload>;
  onUpdateSavedWifi?: (payload: WifiUpdateInput) => Promise<WifiStatusPayload>;
  onDeleteSavedWifi?: (profileName: string) => Promise<WifiStatusPayload>;
  onPowerAction?: (action: 'reboot' | 'poweroff') => Promise<PowerActionResult>;
}

export function StationControlsPanel({
  backendMode,
  onFetchWifi,
  onConnectWifi,
  onUpdateSavedWifi,
  onDeleteSavedWifi,
  onPowerAction,
}: StationControlsPanelProps) {
  const [wifi, setWifi] = useState<WifiStatusPayload | null>(null);
  const [isScanningWifi, setIsScanningWifi] = useState(false);
  const [isConnectingWifi, setIsConnectingWifi] = useState(false);
  const [ssidInput, setSsidInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [hiddenSsid, setHiddenSsid] = useState(false);
  const [autoconnectNew, setAutoconnectNew] = useState(true);
  const [wifiFeedback, setWifiFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [editingProfile, setEditingProfile] = useState<SavedWifiProfile | null>(null);
  const [editSsid, setEditSsid] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editShowPassword, setEditShowPassword] = useState(false);
  const [editAutoconnect, setEditAutoconnect] = useState(true);
  const [editPriority, setEditPriority] = useState('0');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [confirmForgetName, setConfirmForgetName] = useState<string | null>(null);

  const [pendingPower, setPendingPower] = useState<'reboot' | 'poweroff' | null>(null);
  const [isRunningPower, setIsRunningPower] = useState(false);
  const [powerFeedback, setPowerFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const loadWifi = async (scan: boolean) => {
    if (!onFetchWifi || backendMode !== 'live') return;
    setIsScanningWifi(true);
    setWifiFeedback(null);
    try {
      const res = await onFetchWifi(scan);
      setWifi(res);
      if (res.ssid && !ssidInput) {
        setSsidInput(res.ssid);
      }
      if (res.error) {
        setWifiFeedback({ ok: false, message: res.error });
      }
    } catch (err) {
      setWifiFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to query Pi Wi-Fi status.',
      });
    } finally {
      setIsScanningWifi(false);
    }
  };

  useEffect(() => {
    if (backendMode === 'live' && onFetchWifi) {
      void loadWifi(false);
    } else {
      setWifi(null);
      setEditingProfile(null);
      setConfirmForgetName(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendMode]);

  const handleConnectManual = async () => {
    const ssid = ssidInput.trim();
    if (!ssid) {
      setWifiFeedback({ ok: false, message: 'Enter or select a Wi-Fi network SSID.' });
      return;
    }
    if (!onConnectWifi || backendMode !== 'live') {
      setWifiFeedback({ ok: false, message: 'Connect to the Raspberry Pi station first.' });
      return;
    }
    setIsConnectingWifi(true);
    setWifiFeedback(null);
    try {
      const res = await onConnectWifi({
        ssid,
        password: passwordInput,
        hidden: hiddenSsid,
        autoconnect: autoconnectNew,
      });
      setWifi(res);
      setPasswordInput('');
      setWifiFeedback({
        ok: res.connected,
        message: res.connected
          ? `Connected to ${res.ssid ?? ssid}${res.ip_address ? ` (${res.ip_address})` : ''}.`
          : res.error || 'Wi-Fi association did not complete.',
      });
    } catch (err) {
      setWifiFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to connect to Wi-Fi network.',
      });
    } finally {
      setIsConnectingWifi(false);
    }
  };

  const handleConnectSaved = async (profile: SavedWifiProfile) => {
    if (!onConnectWifi || backendMode !== 'live') return;
    setIsConnectingWifi(true);
    setWifiFeedback(null);
    try {
      const res = await onConnectWifi({ profile_name: profile.name });
      setWifi(res);
      setWifiFeedback({
        ok: res.connected,
        message: res.connected
          ? `Switched to saved network ${res.ssid ?? profile.ssid}${res.ip_address ? ` (${res.ip_address})` : ''}.`
          : res.error || `Unable to activate ${profile.name}.`,
      });
    } catch (err) {
      setWifiFeedback({
        ok: false,
        message: err instanceof Error ? err.message : `Failed to switch to ${profile.name}.`,
      });
    } finally {
      setIsConnectingWifi(false);
    }
  };

  const beginEditProfile = (profile: SavedWifiProfile) => {
    setEditingProfile(profile);
    setEditSsid(profile.ssid || profile.name);
    setEditPassword('');
    setEditShowPassword(false);
    setEditAutoconnect(profile.autoconnect);
    setEditPriority(String(profile.priority ?? 0));
    setConfirmForgetName(null);
  };

  const handleSaveProfileEdit = async () => {
    if (!editingProfile || !onUpdateSavedWifi || backendMode !== 'live') return;
    const trimmedSsid = editSsid.trim();
    if (!trimmedSsid) {
      setWifiFeedback({ ok: false, message: 'Saved network SSID cannot be empty.' });
      return;
    }
    const parsedPriority = Number(editPriority);
    setIsSavingProfile(true);
    setWifiFeedback(null);
    try {
      const payload: WifiUpdateInput = {
        profile_name: editingProfile.name,
        ssid: trimmedSsid,
        autoconnect: editAutoconnect,
        priority: Number.isFinite(parsedPriority) ? Math.round(parsedPriority) : 0,
      };
      if (editPassword.length > 0) {
        payload.password = editPassword;
      }
      const res = await onUpdateSavedWifi(payload);
      setWifi(res);
      setEditingProfile(null);
      setEditPassword('');
      setWifiFeedback({
        ok: true,
        message: `Updated saved Wi-Fi profile "${trimmedSsid}".`,
      });
    } catch (err) {
      setWifiFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Failed to update saved Wi-Fi profile.',
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleForgetProfile = async (profileName: string) => {
    if (!onDeleteSavedWifi || backendMode !== 'live') return;
    setIsSavingProfile(true);
    setWifiFeedback(null);
    try {
      const res = await onDeleteSavedWifi(profileName);
      setWifi(res);
      setConfirmForgetName(null);
      if (editingProfile?.name === profileName) {
        setEditingProfile(null);
      }
      setWifiFeedback({
        ok: true,
        message: `Removed saved Wi-Fi profile "${profileName}".`,
      });
    } catch (err) {
      setWifiFeedback({
        ok: false,
        message: err instanceof Error ? err.message : `Failed to remove "${profileName}".`,
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleConfirmPower = async () => {
    if (!pendingPower || !onPowerAction || backendMode !== 'live') return;
    const action = pendingPower;
    setIsRunningPower(true);
    setPowerFeedback(null);
    try {
      const res = await onPowerAction(action);
      setPowerFeedback({ ok: res.ok, message: res.message });
      setPendingPower(null);
    } catch (err) {
      setPowerFeedback({
        ok: false,
        message: err instanceof Error ? err.message : `Failed to ${action} Raspberry Pi.`,
      });
    } finally {
      setIsRunningPower(false);
    }
  };

  const sortedNetworks = sortWifiNetworks(wifi?.networks ?? []);
  const sortedSaved = sortSavedWifiProfiles(wifi?.saved_networks ?? []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Wi-Fi Manager */}
      <section
        aria-label="Raspberry Pi Wi-Fi configuration"
        className="lg:col-span-7 panel-card p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-[var(--ochre)]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Pi Wi-Fi Network ({wifi?.interface ?? 'wlan0'})
            </h2>
          </div>

          <button
            type="button"
            onClick={() => void loadWifi(true)}
            disabled={backendMode !== 'live' || isScanningWifi}
            className="btn btn-sm btn-secondary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isScanningWifi ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{isScanningWifi ? 'Scanning...' : 'Scan Networks'}</span>
          </button>
        </div>

        {/* Connected network summary */}
        <div className="panel-well p-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
          <div>
            <span className="text-[var(--text-muted)]">Connected: </span>
            <span
              className={`font-semibold ${
                backendMode !== 'live'
                  ? 'text-[var(--text-muted)]'
                  : wifi?.connected
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-[var(--ochre)]'
              }`}
            >
              {backendMode !== 'live'
                ? 'Pi offline'
                : wifi?.connected
                  ? wifi.ssid ?? 'Wi-Fi'
                  : wifi === null
                    ? 'Checking...'
                    : 'Disconnected'}
            </span>
          </div>
          <div className="text-[var(--text-secondary)]">
            {wifi?.ip_address ? `IP ${wifi.ip_address}` : 'IP —'}
            {wifi?.signal_percent !== null && wifi?.signal_percent !== undefined
              ? ` · ${wifi.signal_percent}%`
              : ''}
          </div>
        </div>

        {/* Nearby available networks */}
        {sortedNetworks.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Available Networks (tap to select)
            </div>
            <div className="max-h-40 overflow-y-auto rounded-md border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
              {sortedNetworks.map((net) => {
                const selected = ssidInput.trim() === net.ssid;
                return (
                  <button
                    key={net.ssid}
                    type="button"
                    onClick={() => {
                      setSsidInput(net.ssid);
                      setHiddenSsid(false);
                    }}
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-left transition-colors ${
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Wifi className="w-3.5 h-3.5 shrink-0 text-[var(--ochre)]" aria-hidden="true" />
                      <span className="font-semibold text-[var(--text-primary)] truncate">
                        {net.ssid}
                      </span>
                      {net.in_use && (
                        <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-[var(--text-muted)] shrink-0">
                      {net.security && net.security !== '--' && net.security.toLowerCase() !== 'open' && (
                        <Lock className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>{net.signal}%</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Manual / Selected SSID connect form */}
        <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            Connect to Network (Selected or Manual SSID)
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label htmlFor="wifi-ssid" className="block text-[11px] text-[var(--text-muted)] mb-1">
                Wi-Fi SSID
              </label>
              <input
                id="wifi-ssid"
                type="text"
                value={ssidInput}
                onChange={(e) => setSsidInput(e.target.value)}
                placeholder="Type or select SSID"
                className="input-control w-full"
              />
            </div>
            <div>
              <label htmlFor="wifi-password" className="block text-[11px] text-[var(--text-muted)] mb-1">
                Password (leave blank if open)
              </label>
              <div className="relative">
                <input
                  id="wifi-password"
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  className="input-control w-full !pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide Wi-Fi password' : 'Show Wi-Fi password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={autoconnectNew}
                  onChange={(e) => setAutoconnectNew(e.target.checked)}
                  className="rounded border-[var(--border-strong)]"
                />
                <span>Auto-connect on boot</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={hiddenSsid}
                  onChange={(e) => setHiddenSsid(e.target.checked)}
                  className="rounded border-[var(--border-strong)]"
                />
                <span>Hidden SSID</span>
              </label>
            </div>

            <button
              type="button"
              onClick={() => void handleConnectManual()}
              disabled={backendMode !== 'live' || isConnectingWifi || !ssidInput.trim()}
              className="btn btn-md btn-primary"
            >
              {isConnectingWifi ? 'Connecting...' : 'Connect Pi to Wi-Fi'}
            </button>
          </div>
        </div>

        {/* Saved Wi-Fi Profiles */}
        {sortedSaved.length > 0 && (
          <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Saved Networks ({sortedSaved.length})
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Connect without retyping, edit password/priority, or forget
              </span>
            </div>

            <div className="rounded-md border border-[var(--border-hairline)] divide-y divide-[var(--border-hairline)]">
              {sortedSaved.map((profile) => {
                const isEditing = editingProfile?.name === profile.name;
                const isConfirmingForget = confirmForgetName === profile.name;
                return (
                  <div key={profile.name} className="p-2.5 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)] truncate">
                            {profile.ssid || profile.name}
                          </span>
                          {profile.in_use && (
                            <span className="text-[11px] font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              Active
                            </span>
                          )}
                          {profile.autoconnect && (
                            <span className="text-[11px] font-mono text-[var(--text-muted)]">
                              Auto · P{profile.priority}
                            </span>
                          )}
                        </div>
                        {profile.name !== profile.ssid && (
                          <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                            Profile: {profile.name}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!profile.in_use && (
                          <button
                            type="button"
                            onClick={() => void handleConnectSaved(profile)}
                            disabled={backendMode !== 'live' || isConnectingWifi}
                            className="btn btn-sm btn-secondary"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Connect</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingProfile(null) : beginEditProfile(profile)
                          }
                          disabled={backendMode !== 'live'}
                          aria-label={`Edit saved network ${profile.ssid || profile.name}`}
                          className="btn btn-sm btn-secondary"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isEditing ? 'Close' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmForgetName(isConfirmingForget ? null : profile.name)
                          }
                          disabled={backendMode !== 'live' || isSavingProfile}
                          aria-label={`Forget saved network ${profile.ssid || profile.name}`}
                          className="btn btn-icon btn-danger"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {isConfirmingForget && (
                      <div className="panel-well p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text-primary)]">
                          Forget saved profile &ldquo;{profile.ssid || profile.name}&rdquo;?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleForgetProfile(profile.name)}
                            disabled={isSavingProfile}
                            className="btn btn-sm btn-danger-solid"
                          >
                            Confirm Forget
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmForgetName(null)}
                            className="btn btn-sm btn-secondary"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {isEditing && (
                      <div className="panel-well p-3 space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label
                              htmlFor={`edit-ssid-${profile.name}`}
                              className="block text-[11px] text-[var(--text-muted)] mb-1"
                            >
                              SSID
                            </label>
                            <input
                              id={`edit-ssid-${profile.name}`}
                              type="text"
                              value={editSsid}
                              onChange={(e) => setEditSsid(e.target.value)}
                              className="input-control w-full !bg-[var(--bg-surface)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-pass-${profile.name}`}
                              className="block text-[11px] text-[var(--text-muted)] mb-1"
                            >
                              New Password (blank = keep)
                            </label>
                            <div className="relative">
                              <input
                                id={`edit-pass-${profile.name}`}
                                type={editShowPassword ? 'text' : 'password'}
                                value={editPassword}
                                onChange={(e) => setEditPassword(e.target.value)}
                                placeholder="Unchanged"
                                className="input-control w-full !pr-8 !bg-[var(--bg-surface)]"
                              />
                              <button
                                type="button"
                                onClick={() => setEditShowPassword((v) => !v)}
                                aria-label="Toggle saved profile password visibility"
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)]"
                              >
                                {editShowPassword ? (
                                  <EyeOff className="w-3.5 h-3.5" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-prio-${profile.name}`}
                              className="block text-[11px] text-[var(--text-muted)] mb-1"
                            >
                              Priority (higher wins)
                            </label>
                            <input
                              id={`edit-prio-${profile.name}`}
                              type="number"
                              min={-999}
                              max={999}
                              value={editPriority}
                              onChange={(e) => setEditPriority(e.target.value)}
                              className="input-control w-full font-mono tabular-nums !bg-[var(--bg-surface)]"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={editAutoconnect}
                              onChange={(e) => setEditAutoconnect(e.target.checked)}
                              className="rounded border-[var(--border-strong)]"
                            />
                            <span>Auto-connect</span>
                          </label>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleSaveProfileEdit()}
                              disabled={isSavingProfile}
                              className="btn btn-sm btn-primary"
                            >
                              {isSavingProfile ? 'Saving...' : 'Save Changes'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingProfile(null)}
                              className="btn btn-sm btn-secondary"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {wifiFeedback && (
          <p
            className={`text-xs font-semibold ${
              wifiFeedback.ok
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {wifiFeedback.message}
          </p>
        )}
      </section>

      {/* Right column: Pi Power Control */}
      <section
        aria-label="Raspberry Pi power controls"
        className="lg:col-span-5 panel-card p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <Power className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[var(--text-primary)]">Pi Power Control</h2>
        </div>

        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          Safely reboot or shut down the Raspberry Pi before unplugging USB power to protect the SQLite database and SD card.
        </p>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setPowerFeedback(null);
              setPendingPower('reboot');
            }}
            disabled={backendMode !== 'live' || isRunningPower}
            className="btn btn-md btn-secondary w-full"
          >
            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Reboot Pi</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPowerFeedback(null);
              setPendingPower('poweroff');
            }}
            disabled={backendMode !== 'live' || isRunningPower}
            className="btn btn-md btn-danger w-full"
          >
            <Power className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Power Off</span>
          </button>
        </div>

        {pendingPower && (
          <div className="panel-well p-3 space-y-2.5 text-xs border-rose-300 dark:border-rose-800">
            <p className="font-semibold text-[var(--text-primary)]">
              {pendingPower === 'reboot'
                ? 'Confirm Raspberry Pi reboot? The station will be offline for ~25 seconds.'
                : 'Confirm safe shutdown? Wait until the green Pi ACT LED stops blinking before unplugging power.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleConfirmPower()}
                disabled={isRunningPower}
                className="btn btn-sm btn-danger-solid"
              >
                {isRunningPower
                  ? 'Sending...'
                  : pendingPower === 'reboot'
                    ? 'Confirm Reboot'
                    : 'Confirm Power Off'}
              </button>
              <button
                type="button"
                onClick={() => setPendingPower(null)}
                disabled={isRunningPower}
                className="btn btn-sm btn-secondary"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {powerFeedback && (
          <p
            className={`text-xs font-semibold ${
              powerFeedback.ok
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {powerFeedback.message}
          </p>
        )}
      </section>
    </div>
  );
}
