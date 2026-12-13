export const PYTHON_INSTALL_COMMANDS = `pip install SpeechRecognition pyttsx3 psutil pyaudio google-genai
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
WAKE_WORD = "jarvis"
DATA_DIRECTORY = Path("jarvis_data")
NOTES_FILE = DATA_DIRECTORY / "notes.json"
TASKS_FILE = DATA_DIRECTORY / "tasks.json"
PREFS_FILE = DATA_DIRECTORY / "preferences.json"
DATA_DIRECTORY.mkdir(exist_ok=True)

# Update paths according to your Windows/macOS/Linux system
APPLICATIONS = {
    # "chrome": r"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    # "vscode": r"C:\\Users\\YOUR_NAME\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe",
    # "whatsapp": r"C:\\Users\\YOUR_NAME\\AppData\\Local\\WhatsApp\\WhatsApp.exe",
    # "telegram": r"C:\\Users\\YOUR_NAME\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe",
}

WEBSITES = {
    "google": "https://www.google.com",
    "youtube": "https://www.youtube.com",
    "gmail": "https://mail.google.com",
    "whatsapp": "https://web.whatsapp.com",
    "telegram": "https://web.telegram.org",
    "outlook": "https://outlook.live.com",
    "github": "https://github.com",
}


# ==============================
# JARVIS CORE ASSISTANT
# ==============================
class JarvisAssistant:
    def __init__(self):
        self.running = True
        self.recognizer = sr.Recognizer()
        self.engine = pyttsx3.init()
        self.configure_voice()
        self.tasks = self.load_json(TASKS_FILE, [])
        self.notes = self.load_json(NOTES_FILE, [])
        self.preferences = self.load_json(PREFS_FILE, {})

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
        print(f"\\nJARVIS: {message}")
        self.engine.say(message)
        self.engine.runAndWait()

    def listen(self, timeout=5, phrase_time_limit=10):
        try:
            with sr.Microphone() as source:
                print("\\nListening...")
                self.recognizer.adjust_for_ambient_noise(source, duration=0.5)
                audio = self.recognizer.listen(
                    source,
                    timeout=timeout,
                    phrase_time_limit=phrase_time_limit,
                )
            print("Recognizing...")
            command = self.recognizer.recognize_google(audio, language="en-IN")
            command = command.lower().strip()
            print(f"YOU: {command}")
            return command
        except sr.WaitTimeoutError:
            return ""
        except sr.UnknownValueError:
            self.speak("I could not catch that. Please repeat your instruction.")
            return ""
        except sr.RequestError:
            self.speak("The speech recognition service is currently unavailable.")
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

    def open_application(self, application_name):
        application_name = application_name.strip().lower()
        if application_name in WEBSITES:
            self.speak(f"Certainly. Opening {application_name} now.")
            webbrowser.open(WEBSITES[application_name])
            return

        application_command = APPLICATIONS.get(application_name)
        if not application_command:
            self.speak(
                f"I could not find {application_name} in your configured applications. "
                "Add its path to APPLICATIONS to launch it locally."
            )
            return

        try:
            if platform.system() == "Windows":
                subprocess.Popen(application_command)
            else:
                subprocess.Popen([application_command])
            self.speak(f"Right away. Opening {application_name}.")
        except FileNotFoundError:
            self.speak(f"The executable path for {application_name} was not found.")
        except Exception as error:
            print(f"Application error: {error}")
            self.speak(f"I could not open {application_name}.")

    def close_application(self, application_name):
        application_name = application_name.strip().lower()
        application_command = APPLICATIONS.get(application_name)
        if not application_command:
            self.speak(f"I do not have process details for {application_name}.")
            return
        if not self.confirm_action(f"close {application_name}"):
            return

        executable_name = os.path.basename(application_command).lower()
        found = False
        for process in psutil.process_iter(["name"]):
            try:
                if process.info["name"] and executable_name in process.info["name"].lower():
                    process.terminate()
                    found = True
            except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                continue

        if found:
            self.speak(f"Done. Closed {application_name}.")
        else:
            self.speak(f"{application_name} does not appear to be running.")

    def search_web(self, query):
        query = query.strip()
        if not query:
            self.speak("Please tell me what you would like to search for.")
            return
        encoded_query = urllib.parse.quote_plus(query)
        url = f"https://www.google.com/search?q={encoded_query}"
        self.speak(f"Certainly. Searching Google for {query}.")
        webbrowser.open(url)

    def tell_time(self):
        current_time = datetime.datetime.now().strftime("%I:%M %p")
        self.speak(f"The current time is {current_time}.")

    def tell_date(self):
        current_date = datetime.datetime.now().strftime("%A, %d %B %Y")
        self.speak(f"Today is {current_date}.")

    def system_status(self):
        cpu_usage = psutil.cpu_percent(interval=1)
        memory = psutil.virtual_memory()
        battery = psutil.sensors_battery()
        status = (
            f"All systems nominal. CPU usage is {cpu_usage} percent, "
            f"and memory usage is {memory.percent} percent."
        )
        if battery:
            status += f" Battery is at {battery.percent} percent."
            if battery.power_plugged:
                status += " Charger is connected."
        self.speak(status)

    def add_note(self, note_text):
        note_text = note_text.strip()
        if not note_text:
            self.speak("The note cannot be empty.")
            return
        note = {
            "text": note_text,
            "created_at": datetime.datetime.now().isoformat(timespec="seconds"),
        }
        self.notes.append(note)
        self.save_json(NOTES_FILE, self.notes)
        self.speak("Got it. Your note has been saved.")

    def read_notes(self):
        if not self.notes:
            self.speak("You do not have any saved notes.")
            return
        self.speak(f"You have {len(self.notes)} saved notes.")
        for number, note in enumerate(self.notes[-5:], start=1):
            self.speak(f"Note {number}: {note['text']}")

    def add_task(self, task_text):
        task_text = task_text.strip()
        if not task_text:
            self.speak("The task cannot be empty.")
            return
        task = {
            "text": task_text,
            "completed": False,
            "created_at": datetime.datetime.now().isoformat(timespec="seconds"),
        }
        self.tasks.append(task)
        self.save_json(TASKS_FILE, self.tasks)
        self.speak(f"Certainly. Added {task_text} to your task list.")

    def read_tasks(self):
        pending_tasks = [t for t in self.tasks if not t.get("completed", False)]
        if not pending_tasks:
            self.speak("You have no pending tasks for today.")
            return
        self.speak(f"Here are your {len(pending_tasks)} pending tasks for today.")
        for number, task in enumerate(pending_tasks, start=1):
            self.speak(f"Task {number}: {task['text']}")

    def complete_task(self, task_number):
        pending_indexes = [
            index for index, task in enumerate(self.tasks) if not task.get("completed", False)
        ]
        if task_number < 1 or task_number > len(pending_indexes):
            self.speak("That task number is not valid.")
            return
        original_index = pending_indexes[task_number - 1]
        task_text = self.tasks[original_index]["text"]
        self.tasks[original_index]["completed"] = True
        self.save_json(TASKS_FILE, self.tasks)
        self.speak(f"Well done. Marked {task_text} as completed.")

    def save_preference(self, key, value):
        self.preferences[key] = value
        self.save_json(PREFS_FILE, self.preferences)
        self.speak(f"Understood. I will remember that {key} is {value}.")

    def set_alarm(self, hour, minute):
        now = datetime.datetime.now()
        alarm_time = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
        if alarm_time <= now:
            alarm_time += datetime.timedelta(days=1)
        delay_seconds = (alarm_time - now).total_seconds()
        alarm_thread = threading.Thread(
            target=self.alarm_worker,
            args=(delay_seconds, alarm_time),
            daemon=True,
        )
        alarm_thread.start()
        self.speak(f"Certainly. Setting an alarm for {alarm_time.strftime('%I:%M %p')}.")

    def alarm_worker(self, delay_seconds, alarm_time):
        time.sleep(delay_seconds)
        for _ in range(5):
            if not self.running:
                return
            self.speak(f"Alarm. It is {alarm_time.strftime('%I:%M %p')}.")
            time.sleep(2)

    @staticmethod
    def parse_alarm_time(command):
        time_match = re.search(r"(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?", command)
        if not time_match:
            return None
        hour = int(time_match.group(1))
        minute = int(time_match.group(2) or 0)
        period = time_match.group(3)
        if minute > 59:
            return None
        if period:
            period = period.lower()
            if hour < 1 or hour > 12:
                return None
            if period == "pm" and hour != 12:
                hour += 12
            if period == "am" and hour == 12:
                hour = 0
        elif hour > 23:
            return None
        return hour, minute

    def confirm_action(self, action_description):
        self.speak(
            f"Confirmation required: this will {action_description}. "
            "Say confirm to continue or cancel to stop."
        )
        answer = self.listen(timeout=8, phrase_time_limit=4)
        if "confirm" in answer:
            return True
        self.speak("Action cancelled.")
        return False

    def shutdown_computer(self):
        if not self.confirm_action("shut down your computer"):
            return
        self.speak("Shutting down the computer now.")
        if platform.system() == "Windows":
            os.system("shutdown /s /t 5")
        elif platform.system() == "Linux":
            os.system("shutdown -h now")
        elif platform.system() == "Darwin":
            os.system("""osascript -e 'tell app "System Events" to shut down'""")

    def process_command(self, command):
        command = command.lower().strip()
        if command.startswith(WAKE_WORD):
            command = command[len(WAKE_WORD):].strip(" ,")
        if not command:
            self.speak("Yes, how can I help you?")
            return

        if any(phrase in command for phrase in ["hello", "hi jarvis", "how are you"]):
            self.speak("All systems are operational. How may I assist you?")
            return

        if "time" in command:
            self.tell_time()
            return
        if "date" in command or "what day" in command:
            self.tell_date()
            return

        if any(phrase in command for phrase in ["system status", "battery status", "computer status", "cpu usage"]):
            self.system_status()
            return

        if command.startswith("open "):
            target = command.removeprefix("open ").strip()
            self.open_application(target)
            return
        if command.startswith("close "):
            target = command.removeprefix("close ").strip()
            self.close_application(target)
            return

        for prefix in ["search for ", "google ", "search "]:
            if command.startswith(prefix):
                query = command.removeprefix(prefix).strip()
                self.search_web(query)
                return

        for prefix in ["make a note ", "create a note ", "note down "]:
            if command.startswith(prefix):
                self.add_note(command.removeprefix(prefix).strip())
                return
        if any(phrase in command for phrase in ["read my notes", "show my notes"]):
            self.read_notes()
            return

        if command.startswith("remember that "):
            pref = command.removeprefix("remember that ").strip()
            if " is " in pref:
                key, value = pref.split(" is ", 1)
                self.save_preference(key.strip(), value.strip())
            else:
                self.add_note(pref)
            return

        for prefix in ["add task ", "add a task ", "create task ", "todo "]:
            if command.startswith(prefix):
                self.add_task(command.removeprefix(prefix).strip())
                return
        if any(phrase in command for phrase in ["read my tasks", "show my tasks", "tasks for today", "what are my tasks"]):
            self.read_tasks()
            return

        complete_match = re.search(r"(?:complete|finish|done)\\s+task\\s+(\\d+)", command)
        if complete_match:
            self.complete_task(int(complete_match.group(1)))
            return

        if "alarm" in command:
            alarm = self.parse_alarm_time(command)
            if alarm:
                self.set_alarm(*alarm)
            else:
                self.speak("Please specify a valid time, for example, set an alarm for 6:30 AM.")
            return

        if "play" in command and ("music" in command or "playlist" in command):
            self.speak("Opening your preferred music player and starting the workout playlist.")
            webbrowser.open("https://www.youtube.com/results?search_query=workout+music")
            return

        if any(phrase in command for phrase in ["shutdown computer", "shut down computer", "turn off computer"]):
            self.shutdown_computer()
            return

        if command.startswith("send whatsapp message"):
            self.speak("Opening WhatsApp Web. Please select the contact and confirm before sending.")
            webbrowser.open("https://web.whatsapp.com")
            return

        if any(phrase in command for phrase in ["stop jarvis", "exit jarvis", "goodbye jarvis"]):
            self.speak("Standing by. Goodbye.")
            self.running = False
            return

        self.speak("I did not recognize that local command. Try rephrasing or connect Gemini API for open-ended reasoning.")

    def run(self):
        self.speak("JARVIS is online. Say Jarvis followed by your command.")
        while self.running:
            command = self.listen(timeout=5, phrase_time_limit=10)
            if not command:
                continue
            if WAKE_WORD in command:
                wake_position = command.find(WAKE_WORD)
                actual_command = command[wake_position:]
                self.process_command(actual_command)


if __name__ == "__main__":
    try:
        assistant = JarvisAssistant()
        assistant.run()
    except KeyboardInterrupt:
        print("\\nJARVIS terminated by user.")
    except Exception as error:
        print(f"\\nCritical error: {error}")
`;
