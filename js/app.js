const DEFAULT_SETTINGS = {
  workDuration: 25,
  shortBreakDuration: 5,
  longBreakDuration: 15,
  longBreakInterval: 4,
  soundEnabled: true,
};

const STORAGE_KEYS = {
  settings: 'pomodoro-timer.settings',
  progress: 'pomodoro-timer.progress',
};

const PHASES = {
  work: {
    label: 'Work',
    kicker: 'Work session',
    headline: 'Lock in on one important task.',
    description: 'Stay focused for a deep work sprint, then recharge with a well-timed break.',
    durationKey: 'workDuration',
    bodyClass: 'phase-work',
  },
  shortBreak: {
    label: 'Short Break',
    kicker: 'Short recharge',
    headline: 'Step away and let your brain breathe.',
    description: 'Use these few minutes to stretch, hydrate, and return with sharper attention.',
    durationKey: 'shortBreakDuration',
    bodyClass: 'phase-short-break',
  },
  longBreak: {
    label: 'Long Break',
    kicker: 'Long recharge',
    headline: 'Take a deeper reset before the next sprint.',
    description: 'You have earned extra recovery time. Relax a little longer and come back refreshed.',
    durationKey: 'longBreakDuration',
    bodyClass: 'phase-long-break',
  },
};

const state = {
  settings: { ...DEFAULT_SETTINGS },
  progress: {
    date: getTodayKey(),
    completedPomodoros: 0,
  },
  currentPhase: 'work',
  timeRemaining: DEFAULT_SETTINGS.workDuration * 60,
  isRunning: false,
  timerId: null,
  endTimestamp: null,
};

const elements = {
  body: document.body,
  timerDisplay: document.getElementById('timer-display'),
  timerSubtext: document.getElementById('timer-subtext'),
  timerRing: document.getElementById('timer-ring'),
  phaseIndicator: document.getElementById('phase-indicator'),
  phaseStat: document.getElementById('phase-stat'),
  phaseKicker: document.getElementById('phase-kicker'),
  phaseHeadline: document.getElementById('phase-headline'),
  phaseDescription: document.getElementById('phase-description'),
  todayCount: document.getElementById('today-count'),
  completedStat: document.getElementById('completed-stat'),
  workStat: document.getElementById('work-stat'),
  intervalStat: document.getElementById('interval-stat'),
  nextPhasePreview: document.getElementById('next-phase-preview'),
  startPauseButton: document.getElementById('start-pause-btn'),
  resetButton: document.getElementById('reset-btn'),
  skipButton: document.getElementById('skip-btn'),
  soundToggle: document.getElementById('sound-toggle'),
  settingsForm: document.getElementById('settings-form'),
  inputs: {
    workDuration: document.getElementById('work-duration'),
    shortBreakDuration: document.getElementById('short-break-duration'),
    longBreakDuration: document.getElementById('long-break-duration'),
    longBreakInterval: document.getElementById('long-break-interval'),
  },
};

let audioContext = null;

initialize();

function initialize() {
  loadSettings();
  loadProgress();
  syncCurrentPhaseDuration();
  bindEvents();
  renderSettings();
  renderAll();
}

function bindEvents() {
  elements.startPauseButton.addEventListener('click', toggleTimer);
  elements.resetButton.addEventListener('click', resetCurrentPhase);
  elements.skipButton.addEventListener('click', skipPhase);
  elements.soundToggle.addEventListener('change', handleSoundToggle);
  elements.settingsForm.addEventListener('change', handleSettingChange);
  document.addEventListener('pointerdown', prepareAudio, { once: true });
  document.addEventListener('keydown', prepareAudio, { once: true });
}

function handleSoundToggle(event) {
  state.settings.soundEnabled = event.target.checked;
  saveSettings();
  if (state.settings.soundEnabled) {
    prepareAudio();
  }
}

function handleSettingChange(event) {
  const input = event.target;

  if (!(input instanceof HTMLInputElement) || input.type !== 'number') {
    return;
  }

  const rawValue = Number.parseInt(input.value, 10);
  if (Number.isNaN(rawValue)) {
    input.value = String(state.settings[input.name]);
    return;
  }

  const clampedValue = clamp(rawValue, Number(input.min), Number(input.max));
  input.value = String(clampedValue);
  state.settings[input.name] = clampedValue;
  saveSettings();

  if (PHASES[state.currentPhase].durationKey === input.name) {
    state.timeRemaining = getCurrentPhaseDuration();
    if (state.isRunning) {
      state.endTimestamp = Date.now() + state.timeRemaining * 1000;
    }
  }

  renderSettings();
  renderAll();
}

function toggleTimer() {
  if (state.isRunning) {
    pauseTimer();
    return;
  }

  startTimer();
}

function startTimer() {
  if (state.isRunning) {
    return;
  }

  prepareAudio();
  state.isRunning = true;
  state.endTimestamp = Date.now() + state.timeRemaining * 1000;
  state.timerId = window.setInterval(updateTimerTick, 250);
  renderControls();
}

function pauseTimer() {
  if (!state.isRunning) {
    return;
  }

  const remainingMs = Math.max(0, state.endTimestamp - Date.now());
  clearInterval(state.timerId);
  state.timerId = null;
  state.isRunning = false;
  state.endTimestamp = null;
  state.timeRemaining = Math.max(0, Math.ceil(remainingMs / 1000));
  renderControls();
  renderTimer();
}

function resetCurrentPhase() {
  stopTimer();
  state.timeRemaining = getCurrentPhaseDuration();
  renderAll();
}

function skipPhase() {
  stopTimer();
  transitionToNextPhase(false);
  renderAll();
}

function stopTimer() {
  if (state.timerId) {
    clearInterval(state.timerId);
  }

  state.timerId = null;
  state.isRunning = false;
  state.endTimestamp = null;
  renderControls();
}

function updateTimerTick() {
  const remainingMs = state.endTimestamp - Date.now();

  if (remainingMs <= 0) {
    state.timeRemaining = 0;
    renderTimer();
    handlePhaseComplete();
    return;
  }

  state.timeRemaining = Math.ceil(remainingMs / 1000);
  renderTimer();
}

function handlePhaseComplete() {
  stopTimer();

  if (state.currentPhase === 'work') {
    ensureTodayProgress();
    state.progress.completedPomodoros += 1;
    saveProgress();
  }

  playAlarm();
  transitionToNextPhase(true);
  renderAll();
}

function transitionToNextPhase(completedWork) {
  if (state.currentPhase === 'work') {
    const isLongBreak = completedWork && state.progress.completedPomodoros % state.settings.longBreakInterval === 0;
    setPhase(isLongBreak ? 'longBreak' : 'shortBreak');
    return;
  }

  setPhase('work');
}

function setPhase(phase) {
  state.currentPhase = phase;
  state.timeRemaining = getPhaseDuration(phase);
}

function loadSettings() {
  const savedSettings = safeRead(STORAGE_KEYS.settings);

  if (!savedSettings) {
    return;
  }

  state.settings = sanitizeSettings({
    ...DEFAULT_SETTINGS,
    ...savedSettings,
  });
}

function loadProgress() {
  const savedProgress = safeRead(STORAGE_KEYS.progress);

  if (!savedProgress) {
    saveProgress();
    return;
  }

  state.progress = sanitizeProgress(savedProgress);
  ensureTodayProgress();
}

function saveSettings() {
  localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(state.settings));
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(state.progress));
}

function sanitizeSettings(settings) {
  return {
    workDuration: clamp(Number(settings.workDuration) || DEFAULT_SETTINGS.workDuration, 1, 60),
    shortBreakDuration: clamp(Number(settings.shortBreakDuration) || DEFAULT_SETTINGS.shortBreakDuration, 1, 30),
    longBreakDuration: clamp(Number(settings.longBreakDuration) || DEFAULT_SETTINGS.longBreakDuration, 1, 60),
    longBreakInterval: clamp(Number(settings.longBreakInterval) || DEFAULT_SETTINGS.longBreakInterval, 2, 10),
    soundEnabled: typeof settings.soundEnabled === 'boolean' ? settings.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
  };
}

function sanitizeProgress(progress) {
  return {
    date: typeof progress.date === 'string' ? progress.date : getTodayKey(),
    completedPomodoros: Math.max(0, Number.parseInt(progress.completedPomodoros, 10) || 0),
  };
}

function ensureTodayProgress() {
  const todayKey = getTodayKey();

  if (state.progress.date === todayKey) {
    return;
  }

  state.progress = {
    date: todayKey,
    completedPomodoros: 0,
  };
  saveProgress();
}

function syncCurrentPhaseDuration() {
  state.timeRemaining = getPhaseDuration(state.currentPhase);
}

function prepareAudio() {
  if (!state.settings.soundEnabled) {
    return;
  }

  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    return;
  }

  if (!audioContext) {
    audioContext = new AudioContextClass();
  }

  if (audioContext.state === 'suspended') {
    audioContext.resume().catch(() => {});
  }
}

function playAlarm() {
  if (!state.settings.soundEnabled) {
    return;
  }

  prepareAudio();

  if (!audioContext) {
    return;
  }

  const startTime = audioContext.currentTime;
  const notes = [880, 1174, 880];

  notes.forEach((frequency, index) => {
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    const noteStart = startTime + index * 0.22;

    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;

    gainNode.gain.setValueAtTime(0.0001, noteStart);
    gainNode.gain.exponentialRampToValueAtTime(0.18, noteStart + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.18);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.start(noteStart);
    oscillator.stop(noteStart + 0.2);
  });
}

function renderAll() {
  ensureTodayProgress();
  renderPhase();
  renderTimer();
  renderProgress();
  renderControls();
  renderSettings();
}

function renderPhase() {
  const phase = PHASES[state.currentPhase];

  elements.body.classList.remove('phase-work', 'phase-short-break', 'phase-long-break');
  elements.body.classList.add(phase.bodyClass);

  elements.phaseIndicator.textContent = phase.label;
  elements.phaseStat.textContent = phase.label;
  elements.phaseKicker.textContent = phase.kicker;
  elements.phaseHeadline.textContent = phase.headline;
  elements.phaseDescription.textContent = phase.description;
  elements.timerSubtext.textContent = `${state.settings[phase.durationKey]} minute ${phase.label.toLowerCase()} block`;
  elements.nextPhasePreview.textContent = `Next up: ${getNextPhaseLabel()}`;
}

function renderTimer() {
  const formattedTime = formatTime(state.timeRemaining);
  elements.timerDisplay.textContent = formattedTime;

  const totalDuration = getCurrentPhaseDuration();
  const progress = totalDuration === 0 ? 0 : (state.timeRemaining / totalDuration) * 360;
  elements.timerRing.style.setProperty('--progress', `${Math.max(0, progress)}deg`);

  document.title = `${formattedTime} • ${PHASES[state.currentPhase].label} | Pomodoro Timer`;
}

function renderProgress() {
  const completed = state.progress.completedPomodoros;
  elements.todayCount.textContent = completed;
  elements.completedStat.textContent = completed;
  elements.workStat.textContent = state.settings.workDuration;
  elements.intervalStat.textContent = `${state.settings.longBreakInterval} sessions`;
  elements.soundToggle.checked = state.settings.soundEnabled;
}

function renderControls() {
  elements.startPauseButton.textContent = state.isRunning ? 'Pause' : 'Start';
  elements.startPauseButton.setAttribute('aria-label', state.isRunning ? 'Pause timer' : 'Start timer');
}

function renderSettings() {
  elements.inputs.workDuration.value = state.settings.workDuration;
  elements.inputs.shortBreakDuration.value = state.settings.shortBreakDuration;
  elements.inputs.longBreakDuration.value = state.settings.longBreakDuration;
  elements.inputs.longBreakInterval.value = state.settings.longBreakInterval;
}

function getCurrentPhaseDuration() {
  return getPhaseDuration(state.currentPhase);
}

function getPhaseDuration(phase) {
  return state.settings[PHASES[phase].durationKey] * 60;
}

function getNextPhaseLabel() {
  if (state.currentPhase === 'work') {
    const nextCompletedCount = state.progress.completedPomodoros + 1;
    if (nextCompletedCount % state.settings.longBreakInterval === 0) {
      return PHASES.longBreak.label;
    }

    return PHASES.shortBreak.label;
  }

  return PHASES.work.label;
}

function formatTime(totalSeconds) {
  const safeSeconds = Math.max(0, totalSeconds);
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function safeRead(key) {
  try {
    const rawValue = localStorage.getItem(key);
    return rawValue ? JSON.parse(rawValue) : null;
  } catch {
    return null;
  }
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getTodayKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
