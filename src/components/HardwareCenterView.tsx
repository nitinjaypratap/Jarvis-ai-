import {
  Battery,
  Bluetooth,
  Camera,
  Cpu,
  Flashlight,
  HardDrive,
  Mic,
  Network,
  RefreshCw,
  Thermometer,
  Usb,
  Volume2,
} from 'lucide-react';
import type { DeviceHardwareSnapshot } from '../types/jarvis';

interface HardwareCenterViewProps {
  hardware: DeviceHardwareSnapshot;
  autoRefreshSec: number;
  onRefresh: () => void;
  onToggleFlashlight: (nextOn: boolean) => void;
  onSetVolumePercent: (percent: number) => void;
  onOpenDevicePanel: (panel: 'wifi' | 'bluetooth' | 'hotspot' | 'brightness' | 'mobile_data') => void;
}

export function HardwareCenterView({
  hardware,
  autoRefreshSec,
  onRefresh,
  onToggleFlashlight,
  onSetVolumePercent,
  onOpenDevicePanel,
}: HardwareCenterViewProps) {
  const ramUsedMb =
    hardware.ramTotalMb !== null && hardware.ramFreeMb !== null
      ? Math.max(0, hardware.ramTotalMb - hardware.ramFreeMb)
      : null;
  const ramPct =
    hardware.ramTotalMb && ramUsedMb !== null
      ? Math.round((ramUsedMb / hardware.ramTotalMb) * 100)
      : null;

  const diskUsedGb =
    hardware.storageTotalGb !== null && hardware.storageFreeGb !== null
      ? Number(Math.max(0, hardware.storageTotalGb - hardware.storageFreeGb).toFixed(1))
      : null;
  const diskPct =
    hardware.storageTotalGb && diskUsedGb !== null
      ? Math.round((diskUsedGb / hardware.storageTotalGb) * 100)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">Hardware Center</h1>
          <p className="text-sm text-slate-400">
            Real-time diagnostics for CPU, GPU, RAM, disk, battery, temperature, cameras, microphones, Bluetooth, USB, and network interfaces.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {autoRefreshSec > 0 ? `Auto: ${autoRefreshSec}s` : 'Manual refresh'}
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh Telemetry
          </button>
        </div>
      </div>

      {/* Primary Compute & Power Grid */}
      <section aria-label="Core Hardware Telemetry" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">CPU</span>
            <Cpu className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-slate-100 truncate">{hardware.cpuModel}</p>
          <p className="font-mono text-xs text-sky-300 tabular-nums">
            {hardware.cpuCores} cores · {hardware.cpuUsageLabel}
          </p>
          <p className="text-xs text-slate-400 truncate">Platform: {hardware.platform}</p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">GPU Renderer</span>
            <Cpu className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-slate-100 line-clamp-2">{hardware.gpuRenderer}</p>
          <p className="text-xs text-slate-400">WebGL / Hardware Acceleration Active</p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">RAM Allocation</span>
            <HardDrive className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="font-mono text-xl font-bold text-slate-100 tabular-nums">
            {hardware.ramTotalMb
              ? `${(hardware.ramTotalMb / 1024).toFixed(1)} GB Total`
              : 'Browser Managed'}
          </p>
          <p className="font-mono text-xs text-slate-400 tabular-nums">
            {hardware.ramFreeMb !== null
              ? `${(hardware.ramFreeMb / 1024).toFixed(1)} GB Free (${ramPct ?? 0}% used)`
              : 'Host memory limits enforced by sandbox'}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">Disk &amp; Storage Health</span>
            <HardDrive className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="font-mono text-xl font-bold text-slate-100 tabular-nums">
            {hardware.storageFreeGb !== null
              ? `${hardware.storageFreeGb} / ${hardware.storageTotalGb} GB free`
              : 'Quota Available'}
          </p>
          <p className="text-xs text-emerald-300 font-mono tabular-nums">
            {hardware.storageHealthLabel || 'Healthy'} {diskPct !== null ? `· ${diskPct}% used` : ''}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">Battery</span>
            <Battery className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="font-mono text-xl font-bold text-slate-100 tabular-nums">
            {hardware.batteryLevel !== null ? `${hardware.batteryLevel}%` : 'AC / Desktop'}
          </p>
          <p className="text-xs text-slate-400">
            {hardware.batteryLevel !== null
              ? hardware.batteryCharging
                ? 'Charging via adapter'
                : 'Discharging on battery'
              : 'No battery telemetry exposed in browser'}
          </p>
        </div>

        <div className="glass-panel rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">Temperature Sensors</span>
            <Thermometer className="w-4 h-4 text-sky-400" aria-hidden="true" />
          </div>
          <p className="font-mono text-xl font-bold text-slate-100 tabular-nums">
            {hardware.cpuTempC != null
              ? `${hardware.cpuTempC}°C CPU`
              : hardware.batteryTempC != null
                ? `${hardware.batteryTempC}°C Battery`
                : 'Nominal'}
          </p>
          <p className="text-xs text-slate-400">
            {hardware.cpuTempC != null || hardware.batteryTempC != null
              ? 'Hardware thermal sensor active'
              : 'OS thermal probe requires native APK or Desktop Python'}
          </p>
        </div>
      </section>

      {/* Peripherals & Quick Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 glass-panel rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">
            Peripherals &amp; Network Interfaces
          </h2>
          <dl className="divide-y divide-slate-800/80 text-xs">
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="flex items-center gap-2 text-slate-300">
                <Camera className="w-4 h-4 text-sky-400" aria-hidden="true" />
                Camera Sensors
              </dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {hardware.camerasCount} detected
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="flex items-center gap-2 text-slate-300">
                <Mic className="w-4 h-4 text-sky-400" aria-hidden="true" />
                Microphones
              </dt>
              <dd className="font-mono text-slate-100 tabular-nums">
                {hardware.microphonesCount} detected
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="flex items-center gap-2 text-slate-300">
                <Bluetooth className="w-4 h-4 text-sky-400" aria-hidden="true" />
                Bluetooth Devices
              </dt>
              <dd className="font-mono text-slate-100 text-right">
                {hardware.bluetoothDevices.length > 0
                  ? hardware.bluetoothDevices.join(', ')
                  : hardware.bluetoothEnabled === false
                    ? 'Disabled'
                    : 'No paired devices exposed'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="flex items-center gap-2 text-slate-300">
                <Usb className="w-4 h-4 text-sky-400" aria-hidden="true" />
                USB Peripherals
              </dt>
              <dd className="font-mono text-slate-100 text-right">
                {hardware.usbDevices.length > 0
                  ? hardware.usbDevices.join(', ')
                  : 'None authorized'}
              </dd>
            </div>
            <div className="py-3 flex items-center justify-between gap-4">
              <dt className="flex items-center gap-2 text-slate-300">
                <Network className="w-4 h-4 text-sky-400" aria-hidden="true" />
                Network Interfaces
              </dt>
              <dd className="font-mono text-slate-100 text-right tabular-nums">
                {hardware.networkInterfaces.length > 0
                  ? hardware.networkInterfaces.map((i) => `${i.name}: ${i.address}`).join(' · ')
                  : 'Browser network stack'}
              </dd>
            </div>
          </dl>
        </section>

        <section className="lg:col-span-5 glass-panel rounded-xl p-6 space-y-4">
          <h2 className="text-sm font-semibold text-slate-100">Direct Hardware Controls</h2>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onToggleFlashlight(!hardware.flashlightOn)}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border cursor-pointer ${
                hardware.flashlightOn
                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                  : 'bg-slate-900/80 text-slate-200 border-slate-700 hover:border-sky-400/40'
              }`}
            >
              <Flashlight className="w-4 h-4" aria-hidden="true" />
              {hardware.flashlightOn ? 'Flashlight ON' : 'Flashlight OFF'}
            </button>
            <button
              type="button"
              onClick={() => onOpenDevicePanel('bluetooth')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-200 bg-slate-900/80 border border-slate-700 hover:border-sky-400/40 rounded-lg cursor-pointer"
            >
              <Bluetooth className="w-4 h-4 text-sky-400" aria-hidden="true" />
              Bluetooth Panel
            </button>
            <button
              type="button"
              onClick={() => onOpenDevicePanel('brightness')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-200 bg-slate-900/80 border border-slate-700 hover:border-sky-400/40 rounded-lg cursor-pointer"
            >
              Display Brightness
            </button>
            <button
              type="button"
              onClick={() => onOpenDevicePanel('mobile_data')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-200 bg-slate-900/80 border border-slate-700 hover:border-sky-400/40 rounded-lg cursor-pointer"
            >
              Mobile Data
            </button>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs text-slate-300">
              <label htmlFor="hw-volume-slider" className="flex items-center gap-1.5">
                <Volume2 className="w-4 h-4 text-sky-400" aria-hidden="true" />
                System Volume
              </label>
              <span className="font-mono text-sky-300 tabular-nums">{hardware.volumePercent}%</span>
            </div>
            <input
              id="hw-volume-slider"
              type="range"
              min={0}
              max={100}
              value={hardware.volumePercent}
              onChange={(e) => onSetVolumePercent(Number.parseInt(e.target.value, 10))}
              className="w-full accent-sky-400 cursor-pointer"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
