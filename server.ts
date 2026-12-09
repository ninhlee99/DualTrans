import { createServer } from 'node:http';
import { parse } from 'node:url';
import next from 'next';
import { WebSocketServer, WebSocket } from 'ws';
import { EndSensitivity, GoogleGenAI, Modality, StartSensitivity } from '@google/genai';
import type { LiveServerMessage, Session } from '@google/genai';

const dev = process.env.NODE_ENV !== 'production';
const hostname = '0.0.0.0';
const port = Number.parseInt(process.env.PORT ?? '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

// Module-scope Live API client (initialized after app.prepare loads .env files)
let liveAiClient: GoogleGenAI | null = null;
function getLiveAi(): GoogleGenAI {
  if (!liveAiClient) {
    liveAiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return liveAiClient;
}

type LanguageCode = 'en' | 'vi' | 'ja' | 'ko' | 'zh' | 'fr' | 'es' | 'de';
type CabinDirection = 'auto' | 'A_TO_B' | 'B_TO_A';
type EngineMode = 'gemini-4-live' | 'gemini-4-live-translate';

interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  note?: string;
}

interface InitMessage {
  type: 'init';
  langA: LanguageCode;
  langB: LanguageCode;
  direction: CabinDirection;
  engineMode: EngineMode;
  voiceForA?: string;
  voiceForB?: string;
  glossary?: GlossaryEntry[];
}

interface AudioMessage {
  type: 'audio';
  data: string;
  direction: CabinDirection;
}

interface SetDirectionMessage {
  type: 'set_direction';
  direction: CabinDirection;
}

interface UpdateGlossaryMessage {
  type: 'update_glossary';
  glossary: GlossaryEntry[];
}

interface TextTurnMessage {
  type: 'text_turn';
  text: string;
  direction: 'A_TO_B' | 'B_TO_A';
}

interface EndTurnMessage {
  type: 'end_turn';
  direction: CabinDirection;
}

type ClientWsMessage =
  | InitMessage
  | AudioMessage
  | SetDirectionMessage
  | UpdateGlossaryMessage
  | TextTurnMessage
  | EndTurnMessage;

const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: 'English',
  vi: 'Vietnamese (Tiếng Việt)',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Mandarin Chinese',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
};

const REALTIME_VAD_CONFIG = {
  automaticActivityDetection: {
    startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
    endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
    prefixPaddingMs: 100,
    silenceDurationMs: 350,
  },
};

function resolveTargetVoice(
  preferred: string | undefined,
  targetLang: LanguageCode,
  fallback: string
): string {
  const chosen = preferred?.trim() || fallback;
  // Native vi-vn-* voices are Vietnamese-specialized; fall back to warm multilingual Sulafat for other languages
  if (chosen.startsWith('vi-vn-') && targetLang !== 'vi') {
    return 'Sulafat';
  }
  return chosen;
}

function buildLiveSystemInstruction(
  langA: LanguageCode,
  langB: LanguageCode,
  direction: CabinDirection,
  glossary: GlossaryEntry[]
): string {
  const nameA = LANGUAGE_NAMES[langA] ?? 'English';
  const nameB = LANGUAGE_NAMES[langB] ?? 'Vietnamese (Tiếng Việt)';

  let modeRule = '';
  if (direction === 'A_TO_B') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${nameA} directly into natural spoken ${nameB}.`;
  } else if (direction === 'B_TO_A') {
    modeRule = `ACTIVE CHANNEL: Translate all spoken input from ${nameB} directly into natural spoken ${nameA}.`;
  } else {
    modeRule =
      `ACTIVE CHANNEL: Automatic bidirectional simultaneous interpretation.\n` +
      `- When you hear ${nameA}, immediately speak ONLY the natural ${nameB} translation.\n` +
      `- When you hear ${nameB}, immediately speak ONLY the natural ${nameA} translation.`;
  }

  const glossaryBlock =
    glossary.length > 0
      ? `\nMANDATORY GLOSSARY (preserve these exact translations):\n` +
        glossary
          .slice(0, 30)
          .map((g) => `- "${g.source}" <-> "${g.target}"${g.note ? ` (${g.note})` : ''}`)
          .join('\n')
      : '';

  return [
    `You are a professional real-time simultaneous cabin interpreter (phiên dịch viên cabin) operating between ${nameA} (Person A) and ${nameB} (Person B).`,
    modeRule,
    `STRICT INTERPRETER RULES:`,
    `1. Speak ONLY the translated utterance. NEVER reply as an assistant, NEVER answer questions, NEVER add commentary, preambles, or explanations.`,
    `2. Preserve speaker tone, register, politeness, numbers, names, and intent accurately.`,
    `3. Keep phrasing crisp and immediately speakable for real-time earbud listening.`,
    `4. Ignore background noise or unintelligible silence without speaking.`,
    glossaryBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function extractErrorMessage(err: unknown): { code: string; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return {
      code: 'API_KEY_ERROR',
      message: 'API key không hợp lệ hoặc bị từ chối quyền. Vui lòng kiểm tra GEMINI_API_KEY trong Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: 'Hết hạn mức Gemini API (429). Vui lòng kiểm tra hạn mức hoặc thử lại sau ít giây.',
    };
  }
  return {
    code: 'LIVE_API_ERROR',
    message: raw || 'Không thể kết nối phiên dịch trực tiếp Gemini Live.',
  };
}

function attachLiveSocket(wss: WebSocketServer): void {
  wss.on('connection', (clientWs: WebSocket) => {
    let singleSession: Session | null = null;
    let sessionToB: Session | null = null;
    let sessionToA: Session | null = null;

    let currentConfig: {
      langA: LanguageCode;
      langB: LanguageCode;
      direction: CabinDirection;
      engineMode: EngineMode;
      voiceForA: string;
      voiceForB: string;
      glossary: GlossaryEntry[];
    } = {
      langA: 'en',
      langB: 'vi',
      direction: 'auto',
      engineMode: 'gemini-4-live-translate',
      voiceForA: 'Sulafat',
      voiceForB: 'vi-vn-csagent-3',
      glossary: [],
    };

    let closingByClient = false;

    // Keep WebSocket alive through cloud reverse proxies (Render, Cloud Run, Fly.io)
    const keepaliveTimer = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.ping();
      }
    }, 25_000);

    const closeAllSessions = () => {
      closingByClient = true;
      clearInterval(keepaliveTimer);
      try {
        singleSession?.close();
      } catch {
        // ignore close errors
      }
      try {
        sessionToB?.close();
      } catch {
        // ignore close errors
      }
      try {
        sessionToA?.close();
      } catch {
        // ignore close errors
      }
      singleSession = null;
      sessionToB = null;
      sessionToA = null;
    };

    const forwardServerMessage = (
      message: LiveServerMessage,
      forcedDirection?: CabinDirection
    ) => {
      const content = message.serverContent;
      if (!content) return;
      const dir = forcedDirection ?? currentConfig.direction;

      if (content.inputTranscription?.text) {
        safeSend(clientWs, {
          type: 'input_transcript',
          text: content.inputTranscription.text,
          direction: dir,
        });
      }

      if (content.outputTranscription?.text) {
        safeSend(clientWs, {
          type: 'output_transcript',
          text: content.outputTranscription.text,
          direction: dir,
        });
      }

      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          safeSend(clientWs, {
            type: 'audio',
            data: part.inlineData.data,
            direction: dir,
          });
        }
      }

      if (content.interrupted) {
        safeSend(clientWs, {
          type: 'interrupted',
          direction: dir,
        });
      }

      if (content.turnComplete) {
        safeSend(clientWs, {
          type: 'turn_complete',
          direction: dir,
        });
      }
    };

    clientWs.on('message', async (rawData) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(rawData.toString()) as ClientWsMessage;
      } catch {
        return;
      }

      if (msg.type === 'init') {
        if (!process.env.GEMINI_API_KEY) {
          safeSend(clientWs, {
            type: 'error',
            code: 'MISSING_API_KEY',
            message: 'Thiếu GEMINI_API_KEY trên máy chủ. Hãy cấu hình trong Settings > Secrets.',
          });
          return;
        }

        closeAllSessions();
        closingByClient = false;
        currentConfig = {
          langA: msg.langA,
          langB: msg.langB,
          direction: msg.direction,
          engineMode: msg.engineMode,
          voiceForA: resolveTargetVoice(msg.voiceForA, msg.langA, 'Sulafat'),
          voiceForB: resolveTargetVoice(
            msg.voiceForB,
            msg.langB,
            msg.langB === 'vi' ? 'vi-vn-csagent-3' : 'Sulafat'
          ),
          glossary: msg.glossary ?? [],
        };

        const aiClient = getLiveAi();

        try {
          if (msg.engineMode === 'gemini-4-live-translate') {
            const glossaryHint =
              currentConfig.glossary.length > 0
                ? `Glossary: ${currentConfig.glossary
                    .slice(0, 20)
                    .map((g) => `${g.source}=${g.target}`)
                    .join('; ')}`
                : undefined;

            const [toB, toA] = await Promise.all([
              aiClient.live.connect({
                model: 'gemini-4-live-translate',
                config: {
                  responseModalities: [Modality.AUDIO],
                  inputAudioTranscription: {},
                  outputAudioTranscription: {},
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: currentConfig.voiceForB,
                      },
                    },
                  },
                  realtimeInputConfig: REALTIME_VAD_CONFIG,
                  translationConfig: {
                    targetLanguageCode: msg.langB,
                    echoTargetLanguage: false,
                  },
                  ...(glossaryHint ? { systemInstruction: glossaryHint } : {}),
                },
                callbacks: {
                  onmessage: (m) => forwardServerMessage(m, 'A_TO_B'),
                  onerror: (e) => {
                    const info = extractErrorMessage(e);
                    safeSend(clientWs, { type: 'error', ...info });
                  },
                  onclose: (ev) => {
                    if (!closingByClient) {
                      safeSend(clientWs, {
                        type: 'error',
                        code: `LIVE_CLOSED_${ev?.code ?? 'UNKNOWN'}`,
                        message: `Kết nối luồng dịch bị đóng (${ev?.reason || ev?.code || 'ngắt kết nối'}). Nhấn Bắt đầu phiên để kết nối lại.`,
                      });
                    }
                  },
                },
              }),
              aiClient.live.connect({
                model: 'gemini-4-live-translate',
                config: {
                  responseModalities: [Modality.AUDIO],
                  inputAudioTranscription: {},
                  outputAudioTranscription: {},
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: {
                        voiceName: currentConfig.voiceForA,
                      },
                    },
                  },
                  realtimeInputConfig: REALTIME_VAD_CONFIG,
                  translationConfig: {
                    targetLanguageCode: msg.langA,
                    echoTargetLanguage: false,
                  },
                  ...(glossaryHint ? { systemInstruction: glossaryHint } : {}),
                },
                callbacks: {
                  onmessage: (m) => forwardServerMessage(m, 'B_TO_A'),
                  onerror: (e) => {
                    const info = extractErrorMessage(e);
                    safeSend(clientWs, { type: 'error', ...info });
                  },
                  onclose: (ev) => {
                    if (!closingByClient) {
                      safeSend(clientWs, {
                        type: 'error',
                        code: `LIVE_CLOSED_${ev?.code ?? 'UNKNOWN'}`,
                        message: `Kết nối luồng dịch bị đóng (${ev?.reason || ev?.code || 'ngắt kết nối'}). Nhấn Bắt đầu phiên để kết nối lại.`,
                      });
                    }
                  },
                },
              }),
            ]);

            sessionToB = toB;
            sessionToA = toA;

            safeSend(clientWs, {
              type: 'ready',
              engineMode: 'gemini-4-live-translate',
              model: 'gemini-4-live-translate',
            });
          } else {
            const instruction = buildLiveSystemInstruction(
              msg.langA,
              msg.langB,
              msg.direction,
              currentConfig.glossary
            );
            // Single-stream gemini-4-live handles both languages, so prefer warm multilingual voice
            const selectedVoice = currentConfig.voiceForA.startsWith('vi-vn-')
              ? 'Sulafat'
              : currentConfig.voiceForA;

            singleSession = await aiClient.live.connect({
              model: 'gemini-4-live',
              config: {
                responseModalities: [Modality.AUDIO],
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                realtimeInputConfig: REALTIME_VAD_CONFIG,
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: selectedVoice,
                    },
                  },
                },
                systemInstruction: instruction,
              },
              callbacks: {
                onmessage: (m) => forwardServerMessage(m),
                onerror: (e) => {
                  const info = extractErrorMessage(e);
                  safeSend(clientWs, { type: 'error', ...info });
                },
                onclose: (ev) => {
                  if (!closingByClient) {
                    safeSend(clientWs, {
                      type: 'error',
                      code: `LIVE_CLOSED_${ev?.code ?? 'UNKNOWN'}`,
                      message: `Phiên Gemini Live đã đóng (${ev?.reason || ev?.code || 'mất kết nối'}). Nhấn Bắt đầu phiên để kết nối lại.`,
                    });
                  }
                },
              },
            });

            safeSend(clientWs, {
              type: 'ready',
              engineMode: 'gemini-4-live',
              model: 'gemini-4-live',
            });
          }
        } catch (err) {
          const info = extractErrorMessage(err);
          safeSend(clientWs, { type: 'error', ...info });
        }
        return;
      }

      if (msg.type === 'set_direction') {
        currentConfig.direction = msg.direction;
        if (singleSession && currentConfig.engineMode === 'gemini-4-live') {
          try {
            const updatedInstruction = buildLiveSystemInstruction(
              currentConfig.langA,
              currentConfig.langB,
              msg.direction,
              currentConfig.glossary
            );
            singleSession.sendContextUpdate({
              systemInstruction: updatedInstruction,
            });
          } catch {
            // Keep existing session alive if mid-session update fails transiently
          }
        }
        return;
      }

      if (msg.type === 'update_glossary') {
        currentConfig.glossary = msg.glossary;
        if (singleSession && currentConfig.engineMode === 'gemini-4-live') {
          try {
            const updatedInstruction = buildLiveSystemInstruction(
              currentConfig.langA,
              currentConfig.langB,
              currentConfig.direction,
              msg.glossary
            );
            singleSession.sendContextUpdate({
              systemInstruction: updatedInstruction,
            });
          } catch {
            // Ignore transient context update errors
          }
        }
        return;
      }

      if (msg.type === 'audio') {
        const audioPayload = {
          audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
        };
        const dir = msg.direction || currentConfig.direction;

        if (currentConfig.engineMode === 'gemini-4-live-translate') {
          if (dir === 'A_TO_B') {
            sessionToB?.sendRealtimeInput(audioPayload);
          } else if (dir === 'B_TO_A') {
            sessionToA?.sendRealtimeInput(audioPayload);
          } else {
            sessionToB?.sendRealtimeInput(audioPayload);
            sessionToA?.sendRealtimeInput(audioPayload);
          }
        } else {
          singleSession?.sendRealtimeInput(audioPayload);
        }
        return;
      }

      if (msg.type === 'end_turn') {
        const dir = msg.direction || currentConfig.direction;
        if (currentConfig.engineMode === 'gemini-4-live-translate') {
          if (dir === 'A_TO_B') {
            sessionToB?.sendRealtimeInput({ audioStreamEnd: true });
          } else if (dir === 'B_TO_A') {
            sessionToA?.sendRealtimeInput({ audioStreamEnd: true });
          } else {
            sessionToB?.sendRealtimeInput({ audioStreamEnd: true });
            sessionToA?.sendRealtimeInput({ audioStreamEnd: true });
          }
        } else {
          singleSession?.sendRealtimeInput({ audioStreamEnd: true });
        }
        return;
      }

      if (msg.type === 'text_turn') {
        const targetLang =
          msg.direction === 'A_TO_B'
            ? LANGUAGE_NAMES[currentConfig.langB]
            : LANGUAGE_NAMES[currentConfig.langA];
        const sourceLang =
          msg.direction === 'A_TO_B'
            ? LANGUAGE_NAMES[currentConfig.langA]
            : LANGUAGE_NAMES[currentConfig.langB];

        safeSend(clientWs, {
          type: 'input_transcript',
          text: msg.text,
          direction: msg.direction,
        });

        // If already in gemini-4-live mode, use active session with sendClientContent
        if (currentConfig.engineMode === 'gemini-4-live' && singleSession) {
          currentConfig.direction = msg.direction;
          try {
            singleSession.sendContextUpdate({
              systemInstruction: buildLiveSystemInstruction(
                currentConfig.langA,
                currentConfig.langB,
                msg.direction,
                currentConfig.glossary
              ),
            });
            singleSession.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `Translate this ${sourceLang} sentence strictly into spoken ${targetLang}. Say ONLY the ${targetLang} translation: "${msg.text}"`,
                    },
                  ],
                },
              ],
              turnComplete: true,
            });
          } catch (err) {
            const info = extractErrorMessage(err);
            safeSend(clientWs, { type: 'error', ...info });
          }
          return;
        }

        // In dual-stream gemini-4-live-translate mode, run a dedicated one-shot gemini-4-live translation turn
        try {
          const aiClient = getLiveAi();
          const voiceName =
            msg.direction === 'A_TO_B' ? currentConfig.voiceForB : currentConfig.voiceForA;
          let tempSession: Session | null = null;
          tempSession = await aiClient.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
              systemInstruction: buildLiveSystemInstruction(
                currentConfig.langA,
                currentConfig.langB,
                msg.direction,
                currentConfig.glossary
              ),
            },
            callbacks: {
              onmessage: (m) => {
                const content = m.serverContent;
                if (!content) return;
                if (content.outputTranscription?.text) {
                  safeSend(clientWs, {
                    type: 'output_transcript',
                    text: content.outputTranscription.text,
                    direction: msg.direction,
                  });
                }
                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                      direction: msg.direction,
                    });
                  }
                }
                if (content.turnComplete) {
                  safeSend(clientWs, {
                    type: 'turn_complete',
                    direction: msg.direction,
                  });
                  try {
                    tempSession?.close();
                  } catch {
                    // ignore
                  }
                }
              },
              onerror: (e) => {
                const info = extractErrorMessage(e);
                safeSend(clientWs, { type: 'error', ...info });
              },
            },
          });

          tempSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Translate strictly from ${sourceLang} into spoken ${targetLang} only: "${msg.text}"`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } catch (err) {
          const info = extractErrorMessage(err);
          safeSend(clientWs, { type: 'error', ...info });
        }
      }
    });

    clientWs.on('close', () => {
      closeAllSessions();
    });

    clientWs.on('error', () => {
      closeAllSessions();
    });
  });
}

app.prepare().then(() => {
  const wss = new WebSocketServer({ noServer: true });
  attachLiveSocket(wss);

  const server = createServer((req, res) => {
    const parsedUrl = parse(req.url ?? '/', true);
    if (parsedUrl.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    handle(req, res, parsedUrl);
  });

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = parse(req.url ?? '/', true);
    if (pathname === '/api/live-ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  server.listen(port, hostname, () => {
    console.log(`> CabinPair server ready on http://${hostname}:${port}`);
  });
});
