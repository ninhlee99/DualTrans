'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getTargetEarForDirection,
  resolveAutoRoute,
  SAMPLE_CABIN_TRANSCRIPTS,
} from '@/lib/cabin-router';
import {
  CabinDirection,
  CabinSettings,
  ClientWsMessage,
  ConnectionState,
  DEFAULT_CABIN_SETTINGS,
  EarChannel,
  GlossaryEntry,
  ServerWsMessage,
  SpeakerId,
  TranscriptEntry,
} from '@/lib/cabin-types';
import {
  AudioDeviceInfo,
  enumerateAudioDevices,
  StereoCabinAudioEngine,
} from '@/lib/stereo-audio-engine';

const SETTINGS_STORAGE_KEY = 'cabinpair_settings_v3';
const TRANSCRIPTS_STORAGE_KEY = 'cabinpair_transcripts_v1';

interface LiveTurnBuffer {
  inputText: string;
  outputText: string;
  direction: CabinDirection;
  resolvedEar: EarChannel | null;
  pendingAudio: string[];
  flushTimer: ReturnType<typeof setTimeout> | null;
}

type TurnBufferMap = Record<CabinDirection, LiveTurnBuffer>;

function createEmptyTurnBuffer(direction: CabinDirection): LiveTurnBuffer {
  return {
    inputText: '',
    outputText: '',
    direction,
    resolvedEar: null,
    pendingAudio: [],
    flushTimer: null,
  };
}

function createTurnBufferMap(): TurnBufferMap {
  return {
    auto: createEmptyTurnBuffer('auto'),
    A_TO_B: createEmptyTurnBuffer('A_TO_B'),
    B_TO_A: createEmptyTurnBuffer('B_TO_A'),
  };
}

export function useCabinSession() {
  const [settings, setSettings] = useState<CabinSettings>(DEFAULT_CABIN_SETTINGS);
  const [hydrated, setHydrated] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [activeModel, setActiveModel] = useState<string>(DEFAULT_CABIN_SETTINGS.engineMode);
  const [activeSpeaker, setActiveSpeaker] = useState<SpeakerId | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [micWarning, setMicWarning] = useState<string | null>(null);
  const [audioOutputState, setAudioOutputState] = useState<
    AudioContextState | 'uninitialized'
  >('uninitialized');

  const [liveInputText, setLiveInputText] = useState('');
  const [liveOutputText, setLiveOutputText] = useState('');
  const [liveRouteEar, setLiveRouteEar] = useState<EarChannel | null>(null);

  const [micLevel, setMicLevel] = useState(0);
  const [leftMeter, setLeftMeter] = useState(0);
  const [rightMeter, setRightMeter] = useState(0);
  const [testingEar, setTestingEar] = useState<EarChannel | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const [inputDevices, setInputDevices] = useState<AudioDeviceInfo[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioDeviceInfo[]>([]);
  const [supportsSinkId, setSupportsSinkId] = useState(false);

  // Refs for callbacks (no stale closures inside onaudioprocess / ws.onmessage)
  const settingsRef = useRef<CabinSettings>(settings);
  const activeSpeakerRef = useRef<SpeakerId | null>(activeSpeaker);
  const connectionStateRef = useRef<ConnectionState>(connectionState);
  const wsRef = useRef<WebSocket | null>(null);
  const engineRef = useRef<StereoCabinAudioEngine | null>(null);
  const turnBuffersRef = useRef<TurnBufferMap>(createTurnBufferMap());
  const meterDecayRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    activeSpeakerRef.current = activeSpeaker;
  }, [activeSpeaker]);

  useEffect(() => {
    connectionStateRef.current = connectionState;
  }, [connectionState]);

  // Hydrate persisted settings and transcripts from localStorage asynchronously after mount
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      try {
        const savedSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (savedSettings) {
          const parsed = JSON.parse(savedSettings) as Partial<CabinSettings>;
          setSettings((prev) => ({ ...prev, ...parsed }));
        }
        const savedTranscripts = localStorage.getItem(TRANSCRIPTS_STORAGE_KEY);
        if (savedTranscripts) {
          const parsed = JSON.parse(savedTranscripts) as TranscriptEntry[];
          if (Array.isArray(parsed)) {
            setTranscripts(parsed);
          }
        }
      } catch {
        // Ignore malformed localStorage
      }
      setHydrated(true);
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        TRANSCRIPTS_STORAGE_KEY,
        JSON.stringify(transcripts.slice(0, 120))
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [transcripts, hydrated]);

  // Initialize stereo audio engine once
  useEffect(() => {
    const engine = new StereoCabinAudioEngine({
      onEarPulse: (ear, level) => {
        if (ear === 'left') {
          setLeftMeter(level);
        } else {
          setRightMeter(level);
        }
      },
      onOutputStateChange: (state) => {
        setAudioOutputState(state);
      },
    });
    engineRef.current = engine;

    meterDecayRef.current = setInterval(() => {
      setLeftMeter((prev) => (prev < 0.02 ? 0 : prev * 0.72));
      setRightMeter((prev) => (prev < 0.02 ? 0 : prev * 0.72));
      if (connectionStateRef.current !== 'live') {
        setMicLevel((prev) => (prev < 0.02 ? 0 : prev * 0.65));
      }
    }, 90);

    return () => {
      if (meterDecayRef.current) clearInterval(meterDecayRef.current);
      const buffers = turnBuffersRef.current;
      (['auto', 'A_TO_B', 'B_TO_A'] as CabinDirection[]).forEach((dir) => {
        if (buffers[dir].flushTimer) {
          clearTimeout(buffers[dir].flushTimer);
        }
      });
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Session elapsed timer
  useEffect(() => {
    if (connectionState !== 'live') return;
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [connectionState]);

  const refreshDevices = useCallback(async () => {
    const res = await enumerateAudioDevices();
    setInputDevices(res.inputs);
    setOutputDevices(res.outputs);
    setSupportsSinkId(res.supportsSinkId);
  }, []);

  useEffect(() => {
    let active = true;
    enumerateAudioDevices().then((res) => {
      if (!active) return;
      setInputDevices(res.inputs);
      setOutputDevices(res.outputs);
      setSupportsSinkId(res.supportsSinkId);
    });
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
      return () => {
        active = false;
        navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
      };
    }
    return () => {
      active = false;
    };
  }, [refreshDevices]);

  const sendWs = useCallback((payload: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const unlockAudio = useCallback(() => {
    const state = engineRef.current?.unlockOutputAudio();
    if (state) setAudioOutputState(state);
  }, []);

  const flushPendingAudioToEar = useCallback(
    (dir: CabinDirection, ear: EarChannel) => {
      const buf = turnBuffersRef.current[dir];
      if (buf.flushTimer) {
        clearTimeout(buf.flushTimer);
        buf.flushTimer = null;
      }
      buf.resolvedEar = ear;

      if (buf.pendingAudio.length > 0) {
        const isolation = settingsRef.current.stereoIsolation;
        const chunks = buf.pendingAudio.splice(0, buf.pendingAudio.length);
        let playedAny = false;
        for (const b64 of chunks) {
          if (engineRef.current?.enqueuePcm24k(b64, ear, isolation)) {
            playedAny = true;
          }
        }
        if (playedAny) {
          setLiveRouteEar(ear);
        }
      }
    },
    []
  );

  const updateSettings = useCallback(
    (patch: Partial<CabinSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        settingsRef.current = next;
        if (patch.outputDeviceId && engineRef.current) {
          engineRef.current.setOutputDevice(patch.outputDeviceId).catch(() => {});
        }
        if (patch.noiseFilterLevel && engineRef.current) {
          engineRef.current.setNoiseFilterLevel(patch.noiseFilterLevel);
        }
        if (patch.glossary && connectionStateRef.current === 'live') {
          sendWs({ type: 'update_glossary', glossary: next.glossary });
        }
        if (patch.speakingMode && connectionStateRef.current === 'live') {
          if (patch.speakingMode === 'handsfree') {
            activeSpeakerRef.current = null;
            setActiveSpeaker(null);
            sendWs({ type: 'set_direction', direction: 'auto' });
          } else {
            const spk = activeSpeakerRef.current ?? 'A';
            activeSpeakerRef.current = spk;
            setActiveSpeaker(spk);
            sendWs({
              type: 'set_direction',
              direction: spk === 'A' ? 'A_TO_B' : 'B_TO_A',
            });
          }
        }
        return next;
      });
    },
    [sendWs]
  );

  const commitTurnTranscript = useCallback(
    (dir: CabinDirection) => {
      const buf = turnBuffersRef.current[dir];
      if (buf.flushTimer) {
        clearTimeout(buf.flushTimer);
        buf.flushTimer = null;
      }

      const cfg = settingsRef.current;
      const src = buf.inputText.trim();
      const out = buf.outputText.trim();

      // Flush any remaining buffered audio chunks before resetting the turn
      if (buf.pendingAudio.length > 0) {
        const auto = resolveAutoRoute(src, out, cfg.langA, cfg.langB, cfg.swapEars);
        const fallbackEar =
          buf.resolvedEar ??
          auto?.targetEar ??
          getTargetEarForDirection('A_TO_B', cfg.swapEars);
        flushPendingAudioToEar(dir, fallbackEar);
      }

      // In dual-stream Live Translate, the inactive stream receives the mic audio
      // and closes its turn silently with no outputText. Discard without committing.
      const isDualStreamSilentChannel =
        cfg.engineMode === 'gemini-4-live-translate' &&
        (dir === 'A_TO_B' || dir === 'B_TO_A') &&
        !out;

      if (isDualStreamSilentChannel || (!src && !out)) {
        turnBuffersRef.current[dir] = createEmptyTurnBuffer(dir);
        return;
      }

      let speaker: SpeakerId = 'A';
      let targetEar: EarChannel = getTargetEarForDirection('A_TO_B', cfg.swapEars);
      let sourceLang = cfg.langA;
      let targetLang = cfg.langB;

      if (dir === 'A_TO_B') {
        speaker = 'A';
        targetEar = getTargetEarForDirection('A_TO_B', cfg.swapEars);
        sourceLang = cfg.langA;
        targetLang = cfg.langB;
      } else if (dir === 'B_TO_A') {
        speaker = 'B';
        targetEar = getTargetEarForDirection('B_TO_A', cfg.swapEars);
        sourceLang = cfg.langB;
        targetLang = cfg.langA;
      } else {
        const auto = resolveAutoRoute(src, out, cfg.langA, cfg.langB, cfg.swapEars);
        if (auto) {
          speaker = auto.speaker;
          targetEar = auto.targetEar;
          sourceLang = auto.sourceLang;
          targetLang = auto.targetLang;
        }
      }

      const entry: TranscriptEntry = {
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        speaker,
        targetEar,
        sourceLang,
        targetLang,
        sourceText: src,
        translatedText: out,
        timestamp: Date.now(),
      };

      setTranscripts((prev) => [entry, ...prev]);
      turnBuffersRef.current[dir] = createEmptyTurnBuffer(dir);
      setLiveInputText('');
      setLiveOutputText('');
      setLiveRouteEar(null);
    },
    [flushPendingAudioToEar]
  );

  const stopSession = useCallback(() => {
    const buffers = turnBuffersRef.current;
    (['auto', 'A_TO_B', 'B_TO_A'] as CabinDirection[]).forEach((dir) => {
      if (buffers[dir].flushTimer) {
        clearTimeout(buffers[dir].flushTimer);
      }
    });
    turnBuffersRef.current = createTurnBufferMap();
    engineRef.current?.stopMicCapture();
    engineRef.current?.interrupt('both');
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore close error
      }
      wsRef.current = null;
    }
    activeSpeakerRef.current = null;
    setActiveSpeaker(null);
    connectionStateRef.current = 'idle';
    setConnectionState('idle');
    setElapsedSeconds(0);
    setLiveInputText('');
    setLiveOutputText('');
    setLiveRouteEar(null);
    setMicLevel(0);
    setMicWarning(null);
  }, []);

  const startSession = useCallback(async () => {
    // 1. CRITICAL: Unlock output AudioContext synchronously inside the user click gesture!
    const audioState = engineRef.current?.unlockOutputAudio();
    if (audioState) setAudioOutputState(audioState);

    setErrorMessage(null);
    setMicWarning(null);
    setElapsedSeconds(0);
    connectionStateRef.current = 'connecting';
    setConnectionState('connecting');

    const cfg = settingsRef.current;

    // 2. Acquire microphone stream inside the user gesture (with Bluetooth A2DP safeguard)
    let acquiredStream: MediaStream | null = null;
    try {
      const micResult = await engineRef.current?.requestMicStream({
        deviceId: cfg.inputDeviceId,
        echoCancellation: cfg.echoCancellation,
      });
      if (micResult) {
        acquiredStream = micResult.stream;
        if (micResult.usedBluetoothMic) {
          setMicWarning(
            'Đang thu âm qua micro tai nghe Bluetooth. Nếu âm thanh nghe bị đơn âm (Mono), hãy chọn Micro điện thoại trong mục Tai nghe.'
          );
        }
      }
    } catch (micErr) {
      const reason =
        micErr instanceof Error
          ? micErr.message
          : 'Không thể truy cập micro trên thiết bị này.';
      setMicWarning(
        `Không thể mở micro (${reason}). Bạn vẫn có thể kiểm tra dịch cabin qua ô Nhập nhanh bên dưới hoặc cấp quyền micro trong trình duyệt.`
      );
    }

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const wsUrl = `${protocol}://${window.location.host}/api/live-ws`;

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      const initialDirection: CabinDirection =
        cfg.speakingMode === 'handsfree' ? 'auto' : 'A_TO_B';

      sendWs({
        type: 'init',
        langA: cfg.langA,
        langB: cfg.langB,
        direction: initialDirection,
        engineMode: cfg.engineMode,
        voiceForA: cfg.voiceForA,
        voiceForB: cfg.voiceForB,
        glossary: cfg.glossary,
      });
    };

    ws.onmessage = async (event) => {
      let msg: ServerWsMessage;
      try {
        msg = JSON.parse(event.data as string) as ServerWsMessage;
      } catch {
        return;
      }

      const currentCfg = settingsRef.current;

      if (msg.type === 'ready') {
        setActiveModel(msg.model);
        connectionStateRef.current = 'live';
        setConnectionState('live');

        if (currentCfg.speakingMode === 'manual') {
          activeSpeakerRef.current = 'A';
          setActiveSpeaker('A');
        } else {
          activeSpeakerRef.current = null;
          setActiveSpeaker(null);
        }

        if (acquiredStream) {
          try {
            await engineRef.current?.startMicStreaming({
              stream: acquiredStream,
              noiseFilterLevel: settingsRef.current.noiseFilterLevel,
              onChunk: (base64Pcm, rms) => {
                const mode = settingsRef.current.speakingMode;
                const spk = activeSpeakerRef.current;

                if (mode === 'manual' && !spk) {
                  setMicLevel(rms * 0.25);
                  return;
                }
                setMicLevel(rms);
                const dir: CabinDirection =
                  mode === 'handsfree'
                    ? 'auto'
                    : spk === 'A'
                      ? 'A_TO_B'
                      : 'B_TO_A';

                const activeWs = wsRef.current;
                if (
                  activeWs &&
                  activeWs.readyState === WebSocket.OPEN &&
                  activeWs.bufferedAmount < 64_000
                ) {
                  activeWs.send(
                    JSON.stringify({
                      type: 'audio',
                      data: base64Pcm,
                      direction: dir,
                    })
                  );
                }
              },
            });
            refreshDevices();
          } catch (streamErr) {
            const reason =
              streamErr instanceof Error ? streamErr.message : 'Lỗi thu âm PCM';
            setMicWarning(`Lỗi khởi động luồng thu âm (${reason}).`);
          }
        }
        return;
      }

      if (msg.type === 'error') {
        setErrorMessage(msg.message);
        connectionStateRef.current = 'error';
        setConnectionState('error');
        engineRef.current?.stopMicCapture();
        return;
      }

      if (msg.type === 'input_transcript') {
        const dir = msg.direction;
        const buf = turnBuffersRef.current[dir];
        buf.inputText = `${buf.inputText} ${msg.text}`.trim();
        setLiveInputText(buf.inputText);

        if (dir === 'auto') {
          const route = resolveAutoRoute(
            buf.inputText,
            buf.outputText,
            currentCfg.langA,
            currentCfg.langB,
            currentCfg.swapEars
          );
          if (route) {
            flushPendingAudioToEar('auto', route.targetEar);
          }
        }
        return;
      }

      if (msg.type === 'output_transcript') {
        const dir = msg.direction;
        const buf = turnBuffersRef.current[dir];
        buf.outputText = `${buf.outputText} ${msg.text}`.trim();
        if (buf.inputText) {
          setLiveInputText(buf.inputText);
        }
        setLiveOutputText(buf.outputText);

        if (dir === 'A_TO_B' || dir === 'B_TO_A') {
          const ear = getTargetEarForDirection(dir, currentCfg.swapEars);
          buf.resolvedEar = ear;
          engineRef.current?.markEarActive(ear);
          setLiveRouteEar(ear);
          flushPendingAudioToEar(dir, ear);
        } else {
          const route = resolveAutoRoute(
            buf.inputText,
            buf.outputText,
            currentCfg.langA,
            currentCfg.langB,
            currentCfg.swapEars
          );
          if (route) {
            setLiveRouteEar(route.targetEar);
            flushPendingAudioToEar('auto', route.targetEar);
          }
        }
        return;
      }

      if (msg.type === 'audio') {
        const dir = msg.direction;
        // Deterministic direction (Dual-stream Live Translate or Manual A/B)
        if (dir === 'A_TO_B' || dir === 'B_TO_A') {
          const ear = getTargetEarForDirection(dir, currentCfg.swapEars);
          const played = engineRef.current?.enqueuePcm24k(
            msg.data,
            ear,
            currentCfg.stereoIsolation
          );
          if (played) {
            turnBuffersRef.current[dir].resolvedEar = ear;
            setLiveRouteEar(ear);
          }
          return;
        }

        // Auto Hands-Free mode (single-stream gemini-4-live)
        const autoBuf = turnBuffersRef.current.auto;
        if (autoBuf.resolvedEar) {
          const ear = autoBuf.resolvedEar;
          const played = engineRef.current?.enqueuePcm24k(
            msg.data,
            ear,
            currentCfg.stereoIsolation
          );
          if (played) setLiveRouteEar(ear);
          return;
        }

        const auto = resolveAutoRoute(
          autoBuf.inputText,
          autoBuf.outputText,
          currentCfg.langA,
          currentCfg.langB,
          currentCfg.swapEars
        );
        if (auto) {
          flushPendingAudioToEar('auto', auto.targetEar);
          const played = engineRef.current?.enqueuePcm24k(
            msg.data,
            auto.targetEar,
            currentCfg.stereoIsolation
          );
          if (played) setLiveRouteEar(auto.targetEar);
          return;
        }

        // Briefly buffer up to 180ms waiting for first transcript token so audio hits the exact ear
        autoBuf.pendingAudio.push(msg.data);
        if (!autoBuf.flushTimer) {
          autoBuf.flushTimer = setTimeout(() => {
            const c = settingsRef.current;
            const b = turnBuffersRef.current.auto;
            const retryAuto = resolveAutoRoute(
              b.inputText,
              b.outputText,
              c.langA,
              c.langB,
              c.swapEars
            );
            const targetEar = retryAuto
              ? retryAuto.targetEar
              : getTargetEarForDirection('A_TO_B', c.swapEars);
            flushPendingAudioToEar('auto', targetEar);
          }, 180);
        }
        return;
      }

      if (msg.type === 'interrupted') {
        const dir = msg.direction;
        turnBuffersRef.current[dir].pendingAudio = [];
        const earToInterrupt =
          dir === 'A_TO_B' || dir === 'B_TO_A'
            ? getTargetEarForDirection(dir, currentCfg.swapEars)
            : 'both';
        engineRef.current?.interrupt(earToInterrupt);
        return;
      }

      if (msg.type === 'turn_complete') {
        commitTurnTranscript(msg.direction);
      }
    };

    ws.onerror = () => {
      if (acquiredStream) {
        acquiredStream.getTracks().forEach((t) => t.stop());
      }
      setErrorMessage('Mất kết nối WebSocket tới máy chủ phiên dịch Cabin.');
      connectionStateRef.current = 'error';
      setConnectionState('error');
    };

    ws.onclose = () => {
      if (connectionStateRef.current === 'connecting') {
        if (acquiredStream) {
          acquiredStream.getTracks().forEach((t) => t.stop());
        }
        setErrorMessage('Không thể khởi tạo phiên dịch trực tiếp. Vui lòng thử lại.');
        connectionStateRef.current = 'error';
        setConnectionState('error');
      } else if (connectionStateRef.current === 'live') {
        connectionStateRef.current = 'idle';
        setConnectionState('idle');
      }
      engineRef.current?.stopMicCapture();
    };
  }, [commitTurnTranscript, flushPendingAudioToEar, refreshDevices, sendWs]);

  const selectSpeakerChannel = useCallback(
    (speaker: SpeakerId | null) => {
      // Ensure output audio stays unlocked on every tap
      const state = engineRef.current?.unlockOutputAudio();
      if (state) setAudioOutputState(state);

      const prev = activeSpeakerRef.current;
      activeSpeakerRef.current = speaker;
      setActiveSpeaker(speaker);

      if (connectionStateRef.current !== 'live') return;

      if (speaker === null) {
        if (prev) {
          sendWs({
            type: 'end_turn',
            direction: prev === 'A' ? 'A_TO_B' : 'B_TO_A',
          });
        }
        return;
      }

      // If switching from the other speaker, end previous turn first
      if (prev && prev !== speaker) {
        sendWs({
          type: 'end_turn',
          direction: prev === 'A' ? 'A_TO_B' : 'B_TO_A',
        });
      }

      const direction: CabinDirection = speaker === 'A' ? 'A_TO_B' : 'B_TO_A';
      const targetEar = getTargetEarForDirection(direction, settingsRef.current.swapEars);
      turnBuffersRef.current[direction].resolvedEar = targetEar;
      setLiveRouteEar(targetEar);
      sendWs({ type: 'set_direction', direction });
    },
    [sendWs]
  );

  const sendQuickPhrase = useCallback(
    (speaker: SpeakerId, text: string) => {
      const state = engineRef.current?.unlockOutputAudio();
      if (state) setAudioOutputState(state);

      const clean = text.trim();
      if (!clean || connectionStateRef.current !== 'live') return;
      const direction: 'A_TO_B' | 'B_TO_A' = speaker === 'A' ? 'A_TO_B' : 'B_TO_A';
      const targetEar = getTargetEarForDirection(direction, settingsRef.current.swapEars);
      const prevTimer = turnBuffersRef.current[direction].flushTimer;
      if (prevTimer) {
        clearTimeout(prevTimer);
      }
      turnBuffersRef.current[direction] = {
        ...createEmptyTurnBuffer(direction),
        resolvedEar: targetEar,
      };
      setLiveRouteEar(targetEar);
      sendWs({ type: 'text_turn', text: clean, direction });
    },
    [sendWs]
  );

  const stopAudioOutput = useCallback(() => {
    (['auto', 'A_TO_B', 'B_TO_A'] as CabinDirection[]).forEach((dir) => {
      turnBuffersRef.current[dir].pendingAudio = [];
    });
    engineRef.current?.interrupt('both');
  }, []);

  const testEarbud = useCallback((ear: EarChannel) => {
    setTestingEar(ear);
    engineRef.current?.playCalibrationChime(ear, settingsRef.current.stereoIsolation);
    const state = engineRef.current?.getOutputState();
    if (state) setAudioOutputState(state);
    setTimeout(() => {
      setTestingEar((current) => (current === ear ? null : current));
    }, 650);
  }, []);

  const addGlossaryTerm = useCallback(
    (source: string, target: string, note?: string) => {
      const s = source.trim();
      const t = target.trim();
      if (!s || !t) return;
      const entry: GlossaryEntry = {
        id: `gl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: s,
        target: t,
        note: note?.trim() || undefined,
      };
      updateSettings({ glossary: [entry, ...settingsRef.current.glossary] });
    },
    [updateSettings]
  );

  const removeGlossaryTerm = useCallback(
    (id: string) => {
      updateSettings({
        glossary: settingsRef.current.glossary.filter((g) => g.id !== id),
      });
    },
    [updateSettings]
  );

  const loadSampleTranscripts = useCallback(() => {
    setTranscripts(SAMPLE_CABIN_TRANSCRIPTS);
  }, []);

  const clearTranscripts = useCallback(() => {
    setTranscripts([]);
  }, []);

  const swapLanguages = useCallback(() => {
    updateSettings({
      langA: settingsRef.current.langB,
      langB: settingsRef.current.langA,
    });
  }, [updateSettings]);

  return {
    settings,
    updateSettings,
    transcripts,
    connectionState,
    activeModel,
    activeSpeaker,
    errorMessage,
    micWarning,
    audioOutputState,
    liveInputText,
    liveOutputText,
    liveRouteEar,
    micLevel,
    leftMeter,
    rightMeter,
    testingEar,
    elapsedSeconds,
    inputDevices,
    outputDevices,
    supportsSinkId,
    refreshDevices,
    unlockAudio,
    startSession,
    stopSession,
    selectSpeakerChannel,
    sendQuickPhrase,
    stopAudioOutput,
    testEarbud,
    addGlossaryTerm,
    removeGlossaryTerm,
    loadSampleTranscripts,
    clearTranscripts,
    swapLanguages,
  };
}
