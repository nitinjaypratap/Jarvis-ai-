export const PYTHON_INSTALL_COMMANDS = `pip install SpeechRecognition pyttsx3 psutil pyaudio google-genai
# Offline & Neural Speech Engines (Voice Center parity):
pip install vosk openai-whisper edge-tts TTS
# Windows fallback if pyaudio fails:
pip install pipwin && pipwin install pyaudio`;

export const JARVIS_PYTHON_CODE = `import datetime
import json
import os
import platform
import re
import subprocess
import threading
import time
import urllib.parse
import webbrowser
from pathlib import Path

import psutil
import pyttsx3
import speech_recognition as sr

# ==============================
# CONFIGURATION
# ==============================
WAKE_WORDS = ("hey jarvis", "jarvis")
DATA_DIRECTORY = Path("jarvis_data")
NOTES_FILE = DATA_DIRECTORY / "notes.json"
TASKS_FILE = DATA_DIRECTORY / "tasks.json"
PREFS_FILE = DATA_DIRECTORY / "preferences.json"
DATA_DIRECTORY.mkdir(exist_ok=True)

APPLICATIONS = {
    # Configure local executables for Windows / macOS / Linux:
    # "vscode": r"C:\\Users\\YOUR_NAME\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
    # "chrome": r"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    # "outlook": r"C:\\Program Files\\Microsoft Office\\root\\Office16\\OUTLOOK.EXE",
    # "teams": r"C:\\Users\\YOUR_NAME\\AppData\\Local\\Microsoft\\Teams\\current\\Teams.exe",
    # "whatsapp": r"C:\\Users\\YOUR_NAME\\AppData\\Local\\WhatsApp\\WhatsApp.exe",
}

WEBSITES = {
    "google": "https://www.google.com",
    "youtube": "https://www.youtube.com",
    "gmail": "https://mail.google.com",
    "whatsapp": "https://web.whatsapp.com",
    "telegram": "https://web.telegram.org",
    "outlook": "https://outlook.live.com",
    "teams": "https://teams.microsoft.com",
    "github": "https://github.com",
}


class JarvisAssistant:
    def __init__(self, stt_engine="vosk", tts_engine="pyttsx3"):
        self.running = True
        self.os_name = platform.system()
        self.stt_engine = stt_engine
        self.tts_engine = tts_engine
        self.recognizer = sr.Recognizer()
        self.engine = pyttsx3.init()
        self.configure_voice()
        self.tasks = self.load_json(TASKS_FILE, [])
        self.notes = self.load_json(NOTES_FILE, [])
        self.preferences = self.load_json(PREFS_FILE, {})
        self.notifications_paused = False

    def configure_voice(self):
        voices = self.engine.getProperty("voices")
        for voice in voices:
            voice_name = str(voice.name).lower()
            if "english" in voice_name or "david" in voice_name:
                self.engine.setProperty("voice", voice.id)
                break
        self.engine.setProperty("rate", 175)
        self.engine.setProperty("volume", 1.0)

    def speak(self, message):
        print(f"\\nJARVIS ({self.tts_engine}): {message}")
        self.engine.say(message)
        self.engine.runAndWait()

    def listen(self, timeout=5, phrase_time_limit=10):
        try:
            with sr.Microphone() as source:
                print("\\nListening...")
                self.recognizer.adjust_for_ambient_noise(source, duration=0.4)
                audio = self.recognizer.listen(
                    source,
                    timeout=timeout,
                    phrase_time_limit=phrase_time_limit,
                )
            print("Recognizing...")
            if self.stt_engine == "vosk" and hasattr(self.recognizer, "recognize_vosk"):
                try:
                    raw = self.recognizer.recognize_vosk(audio)
                    parsed = json.loads(raw) if isinstance(raw, str) and raw.startswith("{") else {"text": raw}
                    text = str(parsed.get("text", "")).lower().strip()
                    if text:
                        print(f"YOU (Offline Vosk): {text}")
                        return text
                except Exception:
                    pass
            command = self.recognizer.recognize_google(audio, language="en-IN").lower().strip()
            print(f"YOU: {command}")
            return command
        except sr.WaitTimeoutError:
            return ""
        except sr.UnknownValueError:
            return ""
        except sr.RequestError:
            self.speak("Online speech recognition is unreachable. Switch to offline Vosk or console input.")
            return ""
        except Exception as error:
            print(f"Microphone error: {error}")
            return ""

    @staticmethod
    def load_json(file_path, default_value):
        if not file_path.exists():
            return default_value
        try:
            with open(file_path, "r", encoding="utf-8") as file:
                return json.load(file)
        except (json.JSONDecodeError, OSError):
            return default_value

    @staticmethod
    def save_json(file_path, data):
        with open(file_path, "w", encoding="utf-8") as file:
            json.dump(data, file, indent=4, ensure_ascii=False)

    def confirm_action(self, action_description):
        self.speak(f"Confirmation required: {action_description}. Confirm or cancel?")
        answer = input("Confirm? (yes/no): ").strip().lower()
        if answer in ("yes", "y", "confirm"):
            return True
        self.speak("Action cancelled.")
        return False

    def open_application(self, application_name):
        name = application_name.strip().lower()
        if name in WEBSITES:
            self.speak(f"Certainly. Opening {name}. {name.capitalize()} launched.")
            webbrowser.open(WEBSITES[name])
            return
        cmd = APPLICATIONS.get(name)
        if not cmd:
            self.speak(f"Understood. {name} is not mapped in APPLICATIONS; opening web search.")
            webbrowser.open(f"https://www.google.com/search?q={urllib.parse.quote_plus(name)}")
            return
        subprocess.Popen(cmd if self.os_name == "Windows" else [cmd])
        self.speak(f"Right away. Opening {name}.")

    def close_application(self, application_name):
        name = application_name.strip().lower()
        if not self.confirm_action(f"close {name}"):
            return
        terminated = False
        for proc in psutil.process_iter(["name"]):
            try:
                pname = (proc.info.get("name") or "").lower()
                if name in pname:
                    proc.terminate()
                    terminated = True
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                continue
        self.speak(f"Done. Closed {name}." if terminated else f"No running process matched {name}.")

    def hardware_status(self):
        cpu = psutil.cpu_percent(interval=0.5)
        mem = psutil.virtual_memory()
        disk = psutil.disk_usage("/")
        bat = psutil.sensors_battery()
        temps = psutil.sensors_temperatures() if hasattr(psutil, "sensors_temperatures") else {}
        temp_str = ""
        if temps:
            first_group = next(iter(temps.values()), [])
            if first_group:
                temp_str = f" CPU temperature is {first_group[0].current:.1f} C."
        bat_str = f" Battery is {bat.percent:.0f}%{' (charging)' if bat.power_plugged else ''}." if bat else ""
        self.speak(
            f"Certainly. Reading hardware diagnostics on {self.os_name}. "
            f"CPU usage is {cpu}%, RAM usage is {mem.percent}% ({mem.available // (1024**2)} MB free), "
            f"and disk free space is {disk.free // (1024**3)} GB.{temp_str}{bat_str}"
        )

    def set_volume_percent(self, percent):
        clamped = max(0, min(100, int(percent)))
        self.speak(f"Certainly. Setting system volume to {clamped} percent.")
        if self.os_name == "Darwin":
            os.system(f"osascript -e 'set volume output volume {clamped}'")
        elif self.os_name == "Linux":
            os.system(f"pactl set-sink-volume @DEFAULT_SINK@ {clamped}%")
        elif self.os_name == "Windows":
            print(f"[Windows] Use pycaw or nircmd setsysvolume {int(clamped * 655.35)}")

    def wifi_action(self, ssid=None):
        if self.os_name == "Linux" and ssid:
            self.speak(f"Certainly. Connecting to WiFi {ssid}.")
            subprocess.run(["nmcli", "dev", "wifi", "connect", ssid], check=False)
        elif self.os_name == "Windows" and ssid:
            self.speak(f"Certainly. Connecting to WiFi {ssid}.")
            subprocess.run(["netsh", "wlan", "connect", f"name={ssid}"], check=False)
        else:
            self.speak("Certainly. Scanning WiFi profiles.")
            if self.os_name == "Windows":
                subprocess.run(["netsh", "wlan", "show", "profiles"], check=False)
            elif self.os_name == "Linux":
                subprocess.run(["nmcli", "dev", "wifi", "list"], check=False)

    def start_work_mode(self):
        self.speak("Certainly. Executing Work Mode: opening Outlook, Teams, Chrome, pausing notifications, and setting volume to 20%.")
        self.open_application("outlook")
        self.open_application("teams")
        self.open_application("google")
        self.notifications_paused = True
        self.set_volume_percent(20)

    def start_coding_mode(self):
        self.speak("Certainly. Executing Coding Mode: opening VS Code, Chrome, GitHub, Focus Mode, Coding Playlist, and setting volume to 35%.")
        self.open_application("vscode")
        self.open_application("google")
        self.open_application("github")
        self.notifications_paused = True
        self.set_volume_percent(35)

    def process_command(self, raw_command):
        command = raw_command.strip()
        lower = command.lower()
        for wake in WAKE_WORDS:
            if lower.startswith(wake):
                command = command[len(wake):].strip(" ,:-!")
                lower = command.lower()
                break

        if not command:
            self.speak("Yes, how may I assist you?")
            return

        if "start coding mode" in lower:
            self.start_coding_mode()
            return

        if "start work mode" in lower:
            self.start_work_mode()
            return

        if any(k in lower for k in ["battery", "cpu", "ram", "storage", "hardware", "system status"]):
            self.hardware_status()
            return

        if "volume" in lower:
            m = re.search(r"(\\d{1,3})", lower)
            if m:
                self.set_volume_percent(int(m.group(1)))
                return

        if "wifi" in lower:
            m = re.search(r"(?:connect(?:\\s+to)?(?:\\s+wifi)?|wifi\\s+connect)\\s+([\\w.-]+)", command, re.I)
            self.wifi_action(m.group(1) if m else None)
            return

        if lower.startswith("remember "):
            text = command[9:].strip(" :-")
            key, val = text.split(" is ", 1) if " is " in text else ("Saved Memory", text)
            self.preferences[key.strip()] = val.strip()
            self.save_json(PREFS_FILE, self.preferences)
            self.speak(f"Noted. Stored {key.strip()} in permanent memory.")
            return

        if lower.startswith("forget "):
            target = command[7:].strip().lower()
            removed = [k for k in list(self.preferences.keys()) if target in k.lower()]
            for k in removed:
                del self.preferences[k]
            self.save_json(PREFS_FILE, self.preferences)
            self.speak(f"Done. Safely removed {len(removed)} memory entry(s).")
            return

        if lower.startswith("open "):
            self.open_application(command[5:])
            return

        if lower.startswith("close "):
            self.close_application(command[6:])
            return

        if any(k in lower for k in ["shutdown", "power off", "delete file", "format storage"]):
            if self.confirm_action(f"execute '{command}'"):
                if "shutdown" in lower or "power off" in lower:
                    if self.os_name == "Windows":
                        os.system("shutdown /s /t 5")
                    elif self.os_name == "Linux":
                        os.system("shutdown -h now")
                    elif self.os_name == "Darwin":
                        os.system("osascript -e 'tell app \\"System Events\\" to shut down'")
            return

        if any(k in lower for k in ["exit jarvis", "stop jarvis"]):
            self.speak("Standing by. Goodbye.")
            self.running = False
            return

        self.speak("Command acknowledged. Connect Gemini API for open-ended reasoning.")

    def run(self):
        self.speak("JARVIS AI Operating System is online.")
        while self.running:
            cmd = input("\\nJARVIS Console (or press Enter for voice): ").strip()
            if not cmd:
                cmd = self.listen()
            if cmd:
                self.process_command(cmd)


if __name__ == "__main__":
    JarvisAssistant().run()
`;
