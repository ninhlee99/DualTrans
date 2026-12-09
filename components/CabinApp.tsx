'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Bluetooth,
  BookOpen,
  FileText,
  Headphones,
  Radio,
  Square,
} from 'lucide-react';
import { BluetoothAudioSheet } from './BluetoothAudioSheet';
import { CenterHubBridge } from './CenterHubBridge';
import { GlossaryPanel } from './GlossaryPanel';
import { SpeakerDeck } from './SpeakerDeck';
import { TranscriptPanel } from './TranscriptPanel';
import { useCabinSession } from '@/hooks/use-cabin-session';
import { getSpeakerEar } from '@/lib/cabin-router';

type AppTab = 'cabin' | 'transcript' | 'glossary' | 'audio';

const NAV_TABS: readonly {
  id: AppTab;
  label: string;
  icon: typeof Headphones;
}[] = [
  { id: 'cabin', label: 'Phiên dịch', icon: Headphones },
  { id: 'transcript', label: 'Biên bản', icon: FileText },
  { id: 'glossary', label: 'Từ điển', icon: BookOpen },
  { id: 'audio', label: 'Tai nghe', icon: Bluetooth },
] as const;

export function CabinApp() {
  const [activeTab, setActiveTab] = useState<AppTab>('cabin');
  const session = useCabinSession();
  const { settings } = session;

  const earA = getSpeakerEar('A', settings.swapEars);
  const earB = getSpeakerEar('B', settings.swapEars);
  const isLive = session.connectionState === 'live';
  const isConnecting = session.connectionState === 'connecting';

  const earLevelA = earA === 'left' ? session.leftMeter : session.rightMeter;
  const earLevelB = earB === 'right' ? session.rightMeter : session.leftMeter;

  return (
    <div className="min-h-screen bg-[#F6F7F9] pb-20 md:pb-10">
      {/* Strict 3-Zone Top Bar (56px height) */}
      <header className="sticky top-0 z-30 h-14 border-b border-[#DCE2EA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('cabin')}
            className="font-display text-lg font-bold tracking-tight text-[#11161D] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D5BFF]"
          >
            CabinPair
          </button>

          {/* Zone 2: Clean Single-Line Navigation Links (Desktop) */}
          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-7"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative min-h-[44px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#11161D]'
                      : 'text-[#526071] hover:text-[#11161D]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 bg-[#1D5BFF]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            {isLive ? (
              <button
                type="button"
                onClick={session.stopSession}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#11161D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#242D3B] whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span>Dừng phiên</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isConnecting}
                onClick={() => {
                  setActiveTab('cabin');
                  session.startSession();
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1D5BFF] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#174AD4] disabled:opacity-70 whitespace-nowrap shrink-0"
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isConnecting ? 'Đang kết nối...' : 'Bắt đầu phiên'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-5">
        {/* Compact Hero Intro Row (only on main Cabin tab) */}
        {activeTab === 'cabin' && (
          <div className="mb-4 flex flex-col gap-1.5 sm:mb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-xl font-bold text-[#11161D] sm:text-2xl [text-wrap:balance]">
                Phiên dịch Cabin tai nghe Bluetooth hai kênh
              </h1>
              <p className="mt-0.5 text-xs text-[#526071] sm:text-sm">
                Đặt điện thoại ở giữa bàn làm trung tâm thu âm · Mỗi người đeo một bên tai nghe để nghe bản dịch tách kênh độc lập.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('audio')}
              className="hidden sm:inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE2EA] bg-white px-3.5 text-xs font-semibold text-[#11161D] transition-colors hover:bg-[#EAEFF5] whitespace-nowrap shrink-0"
            >
              <Bluetooth className="h-4 w-4 text-[#1D5BFF]" aria-hidden="true" />
              <span>Kiểm tra tai nghe L / R</span>
            </button>
          </div>
        )}

        {/* Active View Content */}
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        >
          {activeTab === 'cabin' && (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
              {/* Left 7 Columns: Mobile tabletop A -> Hub -> B; Desktop Hub -> Side-by-Side L / R */}
              <div className="flex flex-col gap-4 lg:col-span-7">
                <div className="order-2 lg:order-1">
                  <CenterHubBridge
                    connectionState={session.connectionState}
                    activeModel={session.activeModel}
                    engineMode={settings.engineMode}
                    speakingMode={settings.speakingMode}
                    noiseFilterLevel={settings.noiseFilterLevel}
                    langA={settings.langA}
                    langB={settings.langB}
                    earA={earA}
                    earB={earB}
                    swapEars={settings.swapEars}
                    faceToFaceFlip={settings.faceToFaceFlip}
                    micLevel={session.micLevel}
                    elapsedSeconds={session.elapsedSeconds}
                    errorMessage={session.errorMessage}
                    micWarning={session.micWarning}
                    audioOutputState={session.audioOutputState}
                    liveRouteEar={session.liveRouteEar}
                    onStartSession={session.startSession}
                    onStopSession={session.stopSession}
                    onStopAudio={session.stopAudioOutput}
                    onUnlockAudio={session.unlockAudio}
                    onChangeSpeakingMode={(mode) =>
                      session.updateSettings({ speakingMode: mode })
                    }
                    onChangeNoiseFilter={(level) =>
                      session.updateSettings({ noiseFilterLevel: level })
                    }
                    onSwapLanguages={session.swapLanguages}
                    onToggleSwapEars={() =>
                      session.updateSettings({ swapEars: !settings.swapEars })
                    }
                    onToggleFlip={() =>
                      session.updateSettings({
                        faceToFaceFlip: !settings.faceToFaceFlip,
                      })
                    }
                    onSendQuickPhrase={session.sendQuickPhrase}
                  />
                </div>

                {/* On mobile, Speaker A sits above Hub (order-1) and Speaker B below Hub (order-3); on lg+, both sit side-by-side in a 2-col stereo deck */}
                <div className="contents lg:order-2 lg:grid lg:grid-cols-2 lg:gap-4">
                  <div className="order-1 lg:order-none">
                    <SpeakerDeck
                      speaker="A"
                      ear={earA}
                      ownLanguage={settings.langA}
                      partnerLanguage={settings.langB}
                      partnerEar={earB}
                      connectionState={session.connectionState}
                      speakingMode={settings.speakingMode}
                      isActiveSpeaker={session.activeSpeaker === 'A'}
                      isReceivingTranslation={session.liveRouteEar === earA && isLive}
                      earOutputLevel={earLevelA}
                      isTestingEar={session.testingEar === earA}
                      flipped180={settings.faceToFaceFlip}
                      onLanguageChange={(lang) => session.updateSettings({ langA: lang })}
                      onSelectSpeaker={() => session.selectSpeakerChannel('A')}
                      onReleaseSpeaker={() => session.selectSpeakerChannel(null)}
                      onTestEar={() => session.testEarbud(earA)}
                    />
                  </div>

                  <div className="order-3 lg:order-none">
                    <SpeakerDeck
                      speaker="B"
                      ear={earB}
                      ownLanguage={settings.langB}
                      partnerLanguage={settings.langA}
                      partnerEar={earA}
                      connectionState={session.connectionState}
                      speakingMode={settings.speakingMode}
                      isActiveSpeaker={session.activeSpeaker === 'B'}
                      isReceivingTranslation={session.liveRouteEar === earB && isLive}
                      earOutputLevel={earLevelB}
                      isTestingEar={session.testingEar === earB}
                      onLanguageChange={(lang) => session.updateSettings({ langB: lang })}
                      onSelectSpeaker={() => session.selectSpeakerChannel('B')}
                      onReleaseSpeaker={() => session.selectSpeakerChannel(null)}
                      onTestEar={() => session.testEarbud(earB)}
                    />
                  </div>
                </div>
              </div>

              {/* Right 5 Columns: Live Bilingual Transcript Rail */}
              <div className="lg:sticky lg:top-20 lg:col-span-5">
                <TranscriptPanel
                  transcripts={session.transcripts}
                  langA={settings.langA}
                  langB={settings.langB}
                  liveInputText={session.liveInputText}
                  liveOutputText={session.liveOutputText}
                  liveRouteEar={session.liveRouteEar}
                  isLive={isLive}
                  compact
                  onLoadSample={session.loadSampleTranscripts}
                  onClear={session.clearTranscripts}
                />
              </div>
            </div>
          )}

          {activeTab === 'transcript' && (
            <TranscriptPanel
              transcripts={session.transcripts}
              langA={settings.langA}
              langB={settings.langB}
              liveInputText={session.liveInputText}
              liveOutputText={session.liveOutputText}
              liveRouteEar={session.liveRouteEar}
              isLive={isLive}
              onLoadSample={session.loadSampleTranscripts}
              onClear={session.clearTranscripts}
            />
          )}

          {activeTab === 'glossary' && (
            <GlossaryPanel
              glossary={settings.glossary}
              isLive={isLive}
              onAddTerm={session.addGlossaryTerm}
              onRemoveTerm={session.removeGlossaryTerm}
            />
          )}

          {activeTab === 'audio' && (
            <BluetoothAudioSheet
              settings={settings}
              isLive={isLive}
              leftMeter={session.leftMeter}
              rightMeter={session.rightMeter}
              testingEar={session.testingEar}
              inputDevices={session.inputDevices}
              outputDevices={session.outputDevices}
              supportsSinkId={session.supportsSinkId}
              onUpdateSettings={session.updateSettings}
              onTestEar={session.testEarbud}
              onRefreshDevices={session.refreshDevices}
            />
          )}
        </motion.div>
      </main>

      {/* Mobile Bottom Tab Bar (60px height; 56 + 60 = 116px < 15% of 844px) */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[#DCE2EA] bg-white/95 backdrop-blur-md md:hidden"
      >
        <div className="grid h-[60px] grid-cols-4 items-center">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-[#1D5BFF]' : 'text-[#526071]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="whitespace-nowrap">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
