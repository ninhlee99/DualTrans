/**
 * Cloudflare Workers Entry Point for CabinPair
 *
 * - Serves the static Next.js frontend via Cloudflare Workers Assets (`env.ASSETS`)
 * - Handles `GET /api/health`
 * - Handles `GET /api/live-ws` using native Cloudflare `WebSocketPair` + outbound
 *   WebSocket upgrade to Gemini Live API v1beta (`BidiGenerateContent`)
 * - Keeps `GEMINI_API_KEY` strictly server-side in Cloudflare Worker Secrets
 */

import type {
  CabinDirection,
  EngineMode,
  GlossaryEntry,
  LanguageCode,
} from '../lib/cabin-types';
import {
  buildAudioInputWireMessage,
  buildAudioStreamEndWireMessage,
  buildCabinSystemInstruction,
  buildContextUpdateWireMessage,
  buildLiveChatSetupMessage,
  buildLiveTranslateSetupMessage,
  buildTextTurnWireMessage,
  extractClientMessagesFromGeminiFrame,
  GEMINI_LIVE_HTTP_UPGRADE_URL,
  isAllowedWebSocketOrigin,
  isValidDirection,
  isValidEngineMode,
  isValidLanguageCode,
  LANGUAGE_DISPLAY_NAMES,
  sanitizeGlossary,
  sanitizeVoiceName,
} from '../lib/live-protocol';

interface CfWebSocket {
  accept(): void;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  readyState: number;
  addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
  addEventListener(
    type: 'close',
    listener: (ev: { code?: number; reason?: string }) => void
  ): void;
  addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}

interface CfWebSocketPair {
  0: CfWebSocket;
  1: CfWebSocket;
}

interface CfWebSocketResponse extends Response {
  webSocket?: CfWebSocket | null;
}

interface CfAssetsFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface CloudflareEnv {
  GEMINI_API_KEY?: string;
  ASSETS: CfAssetsFetcher;
}

declare const WebSocketPair: {
  new (): CfWebSocketPair;
};

const MAX_INCOMING_MESSAGE_CHARS = 262_144; // 256 KB safety limit

function safeSendClient(ws: CfWebSocket, payload: Record<string, unknown>): void {
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Client socket already closed
  }
}

function decodeWsMessageText(data: unknown): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(data);
  }
  return null;
}

async function openUpstreamGeminiSocket(options: {
  apiKey: string;
  setupPayload: Record<string, unknown>;
  onMessage: (raw: unknown) => void;
  onUnexpectedClose: (code: number, reason: string) => void;
  isClosingByClient: () => boolean;
}): Promise<CfWebSocket> {
  const upstreamRes = (await fetch(GEMINI_LIVE_HTTP_UPGRADE_URL, {
    headers: {
      Upgrade: 'websocket',
      'x-goog-api-key': options.apiKey,
      'User-Agent': 'aistudio-build',
    },
  })) as CfWebSocketResponse;

  const upstreamWs = upstreamRes.webSocket;
  if (!upstreamWs) {
    const status = upstreamRes.status;
    if (status === 401 || status === 403) {
      throw new Error(
        'API key không hợp lệ hoặc bị từ chối quyền (403). Vui lòng kiểm tra GEMINI_API_KEY trong Cloudflare Secrets.'
      );
    }
    if (status === 429) {
      throw new Error(
        'Hết hạn mức Gemini API (429). Vui lòng thử lại sau ít giây.'
      );
    }
    throw new Error(`Không thể nâng cấp WebSocket tới Gemini Live (HTTP ${status}).`);
  }

  upstreamWs.accept();

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const timeoutId = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          upstreamWs.close(1000, 'setup_timeout');
        } catch {
          // ignore
        }
        reject(new Error('Hết thời gian thiết lập phiên Gemini Live.'));
      }
    }, 15_000);

    upstreamWs.addEventListener('message', (ev) => {
      const text = decodeWsMessageText(ev.data);
      if (!text) return;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      if (!settled && parsed.setupComplete) {
        settled = true;
        clearTimeout(timeoutId);
        resolve();
      }
      options.onMessage(parsed);
    });

    upstreamWs.addEventListener('close', (ev) => {
      const code = ev.code ?? 1006;
      const reason = ev.reason ?? '';
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(
          new Error(
            `Gemini Live đóng kết nối khi khởi tạo (${code}${reason ? `: ${reason}` : ''}).`
          )
        );
        return;
      }
      if (!options.isClosingByClient()) {
        options.onUnexpectedClose(code, reason);
      }
    });

    upstreamWs.addEventListener('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timeoutId);
        reject(new Error('Lỗi kết nối WebSocket tới máy chủ Gemini Live.'));
      }
    });

    upstreamWs.send(JSON.stringify(options.setupPayload));
  });

  return upstreamWs;
}

function handleLiveWebSocket(request: Request, env: CloudflareEnv): Response {
  const upgradeHeader = request.headers.get('Upgrade');
  if (!upgradeHeader || upgradeHeader.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }

  if (!isAllowedWebSocketOrigin(request.headers.get('Origin'), request.url)) {
    return new Response('Forbidden origin', { status: 403 });
  }

  const pair = new WebSocketPair();
  const client = pair[0];
  const server = pair[1];
  server.accept();

  let singleSession: CfWebSocket | null = null;
  let sessionToB: CfWebSocket | null = null;
  let sessionToA: CfWebSocket | null = null;
  let closingByClient = false;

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

  const closeAllUpstreams = () => {
    closingByClient = true;
    for (const sock of [singleSession, sessionToB, sessionToA]) {
      try {
        sock?.close(1000, 'session_closed');
      } catch {
        // ignore
      }
    }
    singleSession = null;
    sessionToB = null;
    sessionToA = null;
  };

  const forwardGeminiMessage = (raw: unknown, forcedDirection?: CabinDirection) => {
    const dir = forcedDirection ?? currentConfig.direction;
    const { messages } = extractClientMessagesFromGeminiFrame(raw, dir);
    for (const outMsg of messages) {
      safeSendClient(server, outMsg as unknown as Record<string, unknown>);
    }
  };

  const sendUpstream = (sock: CfWebSocket | null, payload: Record<string, unknown>) => {
    if (!sock) return;
    try {
      sock.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket writes
    }
  };

  server.addEventListener('message', (ev) => {
    const rawText = decodeWsMessageText(ev.data);
    if (!rawText || rawText.length > MAX_INCOMING_MESSAGE_CHARS) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;

    if (type === 'init') {
      const apiKey = env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        safeSendClient(server, {
          type: 'error',
          code: 'MISSING_API_KEY',
          message:
            'Thiếu GEMINI_API_KEY trong Cloudflare Worker Secrets. Hãy thêm bằng `npx wrangler secret put GEMINI_API_KEY` hoặc trên Dashboard Cloudflare.',
        });
        return;
      }

      const langA: LanguageCode = isValidLanguageCode(msg.langA) ? msg.langA : 'en';
      const langB: LanguageCode = isValidLanguageCode(msg.langB) ? msg.langB : 'vi';
      const direction: CabinDirection = isValidDirection(msg.direction)
        ? msg.direction
        : 'auto';
      const engineMode: EngineMode = isValidEngineMode(msg.engineMode)
        ? msg.engineMode
        : 'gemini-4-live-translate';
      const glossary = sanitizeGlossary(msg.glossary);

      closeAllUpstreams();
      closingByClient = false;

      currentConfig = {
        langA,
        langB,
        direction,
        engineMode,
        voiceForA: sanitizeVoiceName(msg.voiceForA, langA, 'Sulafat'),
        voiceForB: sanitizeVoiceName(
          msg.voiceForB,
          langB,
          langB === 'vi' ? 'vi-vn-csagent-3' : 'Sulafat'
        ),
        glossary,
      };

      const onUnexpectedClose = (code: number, reason: string) => {
        safeSendClient(server, {
          type: 'error',
          code: `LIVE_CLOSED_${code}`,
          message: `Kết nối luồng dịch bị đóng (${reason || code}). Nhấn Bắt đầu phiên để kết nối lại.`,
        });
      };

      void (async () => {
        try {
          if (engineMode === 'gemini-4-live-translate') {
            const [toB, toA] = await Promise.all([
              openUpstreamGeminiSocket({
                apiKey,
                setupPayload: buildLiveTranslateSetupMessage({
                  targetLanguageCode: langB,
                  voiceName: currentConfig.voiceForB,
                  glossary,
                }),
                onMessage: (raw) => forwardGeminiMessage(raw, 'A_TO_B'),
                onUnexpectedClose,
                isClosingByClient: () => closingByClient,
              }),
              openUpstreamGeminiSocket({
                apiKey,
                setupPayload: buildLiveTranslateSetupMessage({
                  targetLanguageCode: langA,
                  voiceName: currentConfig.voiceForA,
                  glossary,
                }),
                onMessage: (raw) => forwardGeminiMessage(raw, 'B_TO_A'),
                onUnexpectedClose,
                isClosingByClient: () => closingByClient,
              }),
            ]);

            sessionToB = toB;
            sessionToA = toA;

            safeSendClient(server, {
              type: 'ready',
              engineMode: 'gemini-4-live-translate',
              model: 'gemini-4-live-translate',
            });
          } else {
            const instruction = buildCabinSystemInstruction(
              langA,
              langB,
              direction,
              glossary
            );
            const selectedVoice = currentConfig.voiceForA.startsWith('vi-vn-')
              ? 'Sulafat'
              : currentConfig.voiceForA;

            singleSession = await openUpstreamGeminiSocket({
              apiKey,
              setupPayload: buildLiveChatSetupMessage({
                voiceName: selectedVoice,
                systemInstruction: instruction,
              }),
              onMessage: (raw) => forwardGeminiMessage(raw),
              onUnexpectedClose,
              isClosingByClient: () => closingByClient,
            });

            safeSendClient(server, {
              type: 'ready',
              engineMode: 'gemini-4-live',
              model: 'gemini-4-live',
            });
          }
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : 'Không thể kết nối phiên dịch trực tiếp Gemini Live.';
          safeSendClient(server, {
            type: 'error',
            code: 'LIVE_API_ERROR',
            message,
          });
        }
      })();
      return;
    }

    if (type === 'set_direction' && isValidDirection(msg.direction)) {
      currentConfig.direction = msg.direction;
      if (singleSession && currentConfig.engineMode === 'gemini-4-live') {
        const updated = buildCabinSystemInstruction(
          currentConfig.langA,
          currentConfig.langB,
          msg.direction,
          currentConfig.glossary
        );
        sendUpstream(singleSession, buildContextUpdateWireMessage(updated));
      }
      return;
    }

    if (type === 'update_glossary') {
      currentConfig.glossary = sanitizeGlossary(msg.glossary);
      if (singleSession && currentConfig.engineMode === 'gemini-4-live') {
        const updated = buildCabinSystemInstruction(
          currentConfig.langA,
          currentConfig.langB,
          currentConfig.direction,
          currentConfig.glossary
        );
        sendUpstream(singleSession, buildContextUpdateWireMessage(updated));
      }
      return;
    }

    if (type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
      const dir = isValidDirection(msg.direction)
        ? msg.direction
        : currentConfig.direction;
      const wire = buildAudioInputWireMessage(msg.data);

      if (currentConfig.engineMode === 'gemini-4-live-translate') {
        if (dir === 'A_TO_B') {
          sendUpstream(sessionToB, wire);
        } else if (dir === 'B_TO_A') {
          sendUpstream(sessionToA, wire);
        } else {
          sendUpstream(sessionToB, wire);
          sendUpstream(sessionToA, wire);
        }
      } else {
        sendUpstream(singleSession, wire);
      }
      return;
    }

    if (type === 'end_turn') {
      const dir = isValidDirection(msg.direction)
        ? msg.direction
        : currentConfig.direction;
      const wire = buildAudioStreamEndWireMessage();

      if (currentConfig.engineMode === 'gemini-4-live-translate') {
        if (dir === 'A_TO_B') {
          sendUpstream(sessionToB, wire);
        } else if (dir === 'B_TO_A') {
          sendUpstream(sessionToA, wire);
        } else {
          sendUpstream(sessionToB, wire);
          sendUpstream(sessionToA, wire);
        }
      } else {
        sendUpstream(singleSession, wire);
      }
      return;
    }

    if (
      type === 'text_turn' &&
      typeof msg.text === 'string' &&
      (msg.direction === 'A_TO_B' || msg.direction === 'B_TO_A')
    ) {
      const text = msg.text.trim().slice(0, 2000);
      if (!text) return;
      const turnDir = msg.direction;
      const sourceLang =
        turnDir === 'A_TO_B'
          ? LANGUAGE_DISPLAY_NAMES[currentConfig.langA]
          : LANGUAGE_DISPLAY_NAMES[currentConfig.langB];
      const targetLang =
        turnDir === 'A_TO_B'
          ? LANGUAGE_DISPLAY_NAMES[currentConfig.langB]
          : LANGUAGE_DISPLAY_NAMES[currentConfig.langA];

      safeSendClient(server, {
        type: 'input_transcript',
        text,
        direction: turnDir,
      });

      if (currentConfig.engineMode === 'gemini-4-live' && singleSession) {
        currentConfig.direction = turnDir;
        const instruction = buildCabinSystemInstruction(
          currentConfig.langA,
          currentConfig.langB,
          turnDir,
          currentConfig.glossary
        );
        sendUpstream(singleSession, buildContextUpdateWireMessage(instruction));
        sendUpstream(
          singleSession,
          buildTextTurnWireMessage(
            `Translate this ${sourceLang} sentence strictly into spoken ${targetLang}. Say ONLY the ${targetLang} translation: "${text}"`
          )
        );
        return;
      }

      const apiKey = env.GEMINI_API_KEY?.trim();
      if (!apiKey) return;

      void (async () => {
        let tempSock: CfWebSocket | null = null;
        let tempDone = false;
        try {
          const voiceName =
            turnDir === 'A_TO_B' ? currentConfig.voiceForB : currentConfig.voiceForA;
          const instruction = buildCabinSystemInstruction(
            currentConfig.langA,
            currentConfig.langB,
            turnDir,
            currentConfig.glossary
          );

          tempSock = await openUpstreamGeminiSocket({
            apiKey,
            setupPayload: buildLiveChatSetupMessage({
              voiceName,
              systemInstruction: instruction,
              enableInputTranscription: false,
            }),
            onMessage: (raw) => {
              const { messages } = extractClientMessagesFromGeminiFrame(raw, turnDir);
              for (const outMsg of messages) {
                safeSendClient(server, outMsg as unknown as Record<string, unknown>);
                if (outMsg.type === 'turn_complete') {
                  tempDone = true;
                  try {
                    tempSock?.close(1000, 'turn_done');
                  } catch {
                    // ignore
                  }
                }
              }
            },
            onUnexpectedClose: () => {
              // One-shot turn cleanup
            },
            isClosingByClient: () => tempDone || closingByClient,
          });

          sendUpstream(
            tempSock,
            buildTextTurnWireMessage(
              `Translate strictly from ${sourceLang} into spoken ${targetLang} only: "${text}"`
            )
          );
        } catch (err) {
          const message =
            err instanceof Error ? err.message : 'Không thể xử lý câu dịch nhanh.';
          safeSendClient(server, {
            type: 'error',
            code: 'LIVE_API_ERROR',
            message,
          });
        }
      })();
    }
  });

  server.addEventListener('close', () => {
    closeAllUpstreams();
  });

  server.addEventListener('error', () => {
    closeAllUpstreams();
  });

  return new Response(null, {
    status: 101,
    webSocket: client,
  } as ResponseInit);
}

const cloudflareWorker = {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return new Response(
        JSON.stringify({ ok: true, runtime: 'cloudflare-workers' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    if (url.pathname === '/api/live-ws') {
      return handleLiveWebSocket(request, env);
    }

    return env.ASSETS.fetch(request);
  },
};

export default cloudflareWorker;
