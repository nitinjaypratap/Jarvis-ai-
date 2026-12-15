import { useState } from 'react';
import {
  Ban,
  Gauge,
  Radio,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { resolveApiUrl } from '../lib/api';
import { isNativeAndroid, openNativeSystemPanel } from '../lib/nativeBridge';
import type { HotspotDevice, SpeedTestResult, WifiNetworkEntry } from '../types/jarvis';

interface ConnectivityCenterViewProps {
  wifiNetworks: WifiNetworkEntry[];
  hotspotEnabled: boolean;
  hotspotDevices: HotspotDevice[];
  lastSpeedTest: SpeedTestResult | null;
  onScanWifi: () => void;
  onConnectWifi: (ssid: string) => void;
  onDisconnectWifi: (ssid: string) => void;
  onForgetWifi: (ssid: string) => void;
  onToggleHotspot: (enabled: boolean) => void;
  onBlockHotspotDevice: (id: string) => void;
  onDisconnectHotspotDevice: (id: string) => void;
  onRecordSpeedTest: (result: SpeedTestResult) => void;
}

export function ConnectivityCenterView({
  wifiNetworks,
  hotspotEnabled,
  hotspotDevices,
  lastSpeedTest,
  onScanWifi,
  onConnectWifi,
  onDisconnectWifi,
  onForgetWifi,
  onToggleHotspot,
  onBlockHotspotDevice,
  onDisconnectHotspotDevice,
  onRecordSpeedTest,
}: ConnectivityCenterViewProps) {
  const [subTab, setSubTab] = useState<'wifi' | 'hotspot'>('wifi');
  const [testingSpeed, setTestingSpeed] = useState(false);
  const [speedError, setSpeedError] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const currentNetwork = wifiNetworks.find((n) => n.connected) || null;
  const savedCount = wifiNetworks.filter((n) => n.saved).length;
  const nativeAndroid = isNativeAndroid();

  const handleScan = () => {
    setScanning(true);
    onScanWifi();
    setTimeout(() => setScanning(false), 500);
  };

  const handleRunSpeedTest = async () => {
    setTestingSpeed(true);
    setSpeedError(null);
    try {
      const pingStart = performance.now();
      const pingRes = await fetch(resolveApiUrl('/api/health'), { cache: 'no-store' });
      const pingMs = Math.max(1, Math.round(performance.now() - pingStart));
      if (!pingRes.ok) throw new Error('Health probe failed');

      const bytes = 262144; // 256 KB test payload
      const dlStart = performance.now();
      const dlRes = await fetch(resolveApiUrl(`/api/jarvis/speedtest?bytes=${bytes}`), {
        cache: 'no-store',
      });
      const buf = await dlRes.arrayBuffer();
      const elapsedSec = Math.max(0.005, (performance.now() - dlStart) / 1000);
      const mbps = Number((((buf.byteLength * 8) / elapsedSec) / 1_000_000).toFixed(1));

      onRecordSpeedTest({
        downloadMbps: mbps,
        pingMs,
        testedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        serverLabel: 'JARVIS Local Link',
      });
    } catch {
      setSpeedError('Speed test probe unavailable while offline.');
    } finally {
      setTestingSpeed(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">WiFi Center &amp; Hotspot Dashboard</h1>
          <p className="text-sm text-slate-400">
            Manage wireless networks, measure real throughput, and inspect or disconnect hotspot clients.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Connectivity sections"
          className="inline-flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg self-start sm:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'wifi'}
            onClick={() => setSubTab('wifi')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'wifi'
                ? 'bg-sky-400 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            WiFi Center
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'hotspot'}
            onClick={() => setSubTab('hotspot')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'hotspot'
                ? 'bg-sky-400 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Hotspot Dashboard ({hotspotDevices.length})
          </button>
        </div>
      </div>

      {/* WIFI CENTER */}
      {subTab === 'wifi' && (
        <div className="space-y-6">
          <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="glass-panel rounded-xl p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Current Network</p>
              <p className="text-base font-semibold text-slate-100 flex items-center gap-2">
                {currentNetwork ? (
                  <>
                    <Wifi className="w-4 h-4 text-sky-400" aria-hidden="true" />
                    <span>{currentNetwork.ssid}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-4 h-4 text-slate-500" aria-hidden="true" />
                    <span>Disconnected</span>
                  </>
                )}
              </p>
              <p className="text-xs font-mono text-slate-400 tabular-nums">
                {currentNetwork
                  ? `${currentNetwork.signalDbm} dBm · ${currentNetwork.frequencyBand} · ${currentNetwork.security}`
                  : 'Select a network below to connect'}
              </p>
            </div>

            <div className="glass-panel rounded-xl p-5 space-y-1.5">
              <p className="text-xs text-slate-400">Saved Networks</p>
              <p className="font-mono text-2xl font-bold text-slate-100 tabular-nums">
                {savedCount}
              </p>
              <p className="text-xs text-slate-400">
                {wifiNetworks.length} networks detected in range
              </p>
            </div>

            <div className="glass-panel rounded-xl p-5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-400">Speed Test</p>
                <button
                  type="button"
                  onClick={() => void handleRunSpeedTest()}
                  disabled={testingSpeed}
                  className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-400 rounded-md cursor-pointer"
                >
                  <Gauge className="w-3.5 h-3.5" aria-hidden="true" />
                  {testingSpeed ? 'Testing...' : 'Run Speed Test'}
                </button>
              </div>
              <p
                data-testid="speedtest-readout"
                className="font-mono text-xl font-bold text-sky-300 tabular-nums"
              >
                {lastSpeedTest ? `${lastSpeedTest.downloadMbps} Mbps` : 'Not tested'}
              </p>
              <p className="text-xs font-mono text-slate-400 tabular-nums">
                {lastSpeedTest
                  ? `Ping: ${lastSpeedTest.pingMs} ms · ${lastSpeedTest.testedAt}`
                  : speedError || 'Measures real HTTP payload throughput'}
              </p>
            </div>
          </section>

          <section className="glass-panel rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-100">Available &amp; Saved WiFi Networks</h2>
              <div className="flex items-center gap-2">
                {nativeAndroid && (
                  <button
                    type="button"
                    onClick={() => openNativeSystemPanel('wifi')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                  >
                    Open Android WiFi Panel
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleScan}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Scan Networks
                </button>
              </div>
            </div>

            {wifiNetworks.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">
                No WiFi networks in cache. Tap Scan Networks to discover access points.
              </p>
            ) : (
              <ul className="divide-y divide-slate-800/80">
                {wifiNetworks.map((net) => (
                  <li
                    key={net.bssid}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100">{net.ssid}</span>
                        {net.connected && (
                          <span className="text-xs font-medium text-emerald-300">· Connected</span>
                        )}
                        {net.saved && !net.connected && (
                          <span className="text-xs text-sky-300">· Saved</span>
                        )}
                      </div>
                      <p className="text-xs font-mono text-slate-400 tabular-nums">
                        {net.signalDbm} dBm · {net.frequencyBand} · {net.security} · {net.bssid}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {net.connected ? (
                        <button
                          type="button"
                          onClick={() => onDisconnectWifi(net.ssid)}
                          className="px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 rounded-lg cursor-pointer"
                        >
                          Disconnect
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onConnectWifi(net.ssid)}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg cursor-pointer"
                        >
                          Connect
                        </button>
                      )}
                      {net.saved && (
                        <button
                          type="button"
                          onClick={() => onForgetWifi(net.ssid)}
                          aria-label={`Forget network ${net.ssid}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 border border-slate-700 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Forget
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* HOTSPOT DASHBOARD */}
      {subTab === 'hotspot' && (
        <div className="space-y-6">
          <section className="glass-panel rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className={`p-3 rounded-xl border ${
                  hotspotEnabled
                    ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                    : 'bg-slate-900 border-slate-800 text-slate-400'
                }`}
              >
                <Radio className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-100">
                  Mobile Hotspot: {hotspotEnabled ? 'ON' : 'OFF'}
                </h2>
                <p className="text-xs text-slate-400">
                  {hotspotEnabled
                    ? `${hotspotDevices.filter((d) => !d.blocked).length} active devices connected`
                    : 'Hotspot is currently off. Enable to monitor client connections.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {nativeAndroid && (
                <button
                  type="button"
                  onClick={() => openNativeSystemPanel('hotspot')}
                  className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
                >
                  Open Android Hotspot Settings
                </button>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={hotspotEnabled}
                onClick={() => onToggleHotspot(!hotspotEnabled)}
                className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  hotspotEnabled
                    ? 'bg-rose-500 hover:bg-rose-400 text-white'
                    : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                }`}
              >
                {hotspotEnabled ? 'Turn Hotspot OFF' : 'Turn Hotspot ON'}
              </button>
            </div>
          </section>

          <section className="glass-panel rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-slate-100">Connected Hotspot Devices</h2>
            {hotspotDevices.length === 0 ? (
              <p className="text-sm text-slate-400 py-8 text-center">
                No connected devices currently attached to the hotspot.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Device Name</th>
                      <th className="py-2.5 pr-4 font-medium">IP Address</th>
                      <th className="py-2.5 pr-4 font-medium">MAC Address</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Duration</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Data Usage</th>
                      <th className="py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {hotspotDevices.map((dev) => (
                      <tr key={dev.id} className="hover:bg-slate-800/30">
                        <td className="py-3 pr-4 font-medium text-slate-100">
                          <div>{dev.deviceName}</div>
                          {dev.blocked && (
                            <span className="text-[11px] text-rose-300 flex items-center gap-1 mt-0.5">
                              <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                              Blocked
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-300 tabular-nums">
                          {dev.ipAddress}
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-400 tabular-nums">
                          {dev.macAddress}
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-300 text-right tabular-nums">
                          {dev.durationMinutes} min
                        </td>
                        <td className="py-3 pr-4 font-mono text-sky-300 text-right tabular-nums">
                          {dev.dataUsageMb.toFixed(1)} MB
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onBlockHotspotDevice(dev.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border cursor-pointer ${
                                dev.blocked
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                                  : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                              }`}
                            >
                              <Ban className="w-3 h-3" aria-hidden="true" />
                              {dev.blocked ? 'Unblock' : 'Block'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDisconnectHotspotDevice(dev.id)}
                              className="px-2.5 py-1 text-xs font-medium text-rose-300 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 rounded-md cursor-pointer"
                            >
                              Disconnect
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
